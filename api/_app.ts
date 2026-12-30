import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';

const BASE_DIR = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
const ADMIN_GOOGLE_EMAIL = 'yuliwinarsih771@guru.sma.belajar.id';

function resolveStoreDir(): string {
  if (process.env.SAS_DATA_DIR?.trim()) {
    return path.resolve(process.env.SAS_DATA_DIR.trim());
  }
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), 'raporsas-data');
  }
  const localDir = path.resolve(BASE_DIR, '..', 'data');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    return path.join(os.tmpdir(), 'raporsas-data');
  }
}

const STORE_DIR = resolveStoreDir();
const STORE_PATH = path.join(STORE_DIR, 'sas-store.json');
const LOGO_FILE_PATH = path.join(STORE_DIR, 'brand-logo.png');

// Session signing key: process.env.SESSION_SECRET with in-memory randomBytes(32) fallback
const SESSION_SECRET: Buffer = process.env.SESSION_SECRET
  ? Buffer.from(process.env.SESSION_SECRET, 'utf8')
  : crypto.randomBytes(32);

function resolveFirebaseConfig(): { projectId: string; databaseId: string } {
  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  const envDatabaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_DATABASE_ID ||
    ''
  ).trim();

  if (envProjectId && envProjectId !== 'remixed-project-id') {
    return { projectId: envProjectId, databaseId: envDatabaseId || '(default)' };
  }

  const candidateConfigs = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(BASE_DIR, '..', 'firebase-applet-config.json'),
    path.resolve(BASE_DIR, 'firebase-applet-config.json'),
    '/var/task/firebase-applet-config.json',
    '/var/task/api/firebase-applet-config.json',
  ];
  for (const cfgPath of candidateConfigs) {
    try {
      if (fs.existsSync(cfgPath)) {
        const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
          projectId?: string;
          firestoreDatabaseId?: string;
        };
        if (rawCfg?.projectId && rawCfg.projectId !== 'remixed-project-id') {
          return {
            projectId: rawCfg.projectId,
            databaseId:
              rawCfg.firestoreDatabaseId?.trim() ||
              envDatabaseId ||
              'ai-studio-raporsasaplikasi-038fb5bd-a3a4-4e3e-b39a-5a26ce6587c7',
          };
        }
      }
    } catch {
      // Try next path
    }
  }
  return {
    projectId: '',
    databaseId: envDatabaseId || 'ai-studio-raporsasaplikasi-038fb5bd-a3a4-4e3e-b39a-5a26ce6587c7',
  };
}

const { projectId: firebaseProjectId, databaseId: firestoreDatabaseId } = resolveFirebaseConfig();

// Lazy-load Firebase Admin ONLY for verifyIdToken (zero IAM required, fast cold start)
async function verifyFirebaseIdToken(idToken: string) {
  if (!firebaseProjectId) return null;
  const [{ getApp, getApps, initializeApp }, { getAuth }] = await Promise.all([
    import('firebase-admin/app'),
    import('firebase-admin/auth'),
  ]);
  if (!getApps().length) {
    initializeApp({ projectId: firebaseProjectId });
  }
  return getAuth(getApp()).verifyIdToken(idToken);
}

// --- Data Interfaces ---
interface SchoolConfig {
  appName?: string;
  appLogoUrl?: string;
  appLogoPreset?: 'spreadsheet' | 'graduation' | 'book' | 'award' | 'school' | 'shield';
  appLogoColor?: 'blue' | 'emerald' | 'indigo' | 'rose' | 'slate' | 'amber';
  namaSekolah: string;
  alamatSekolah: string;
  kelas: string;
  fase: string;
  semester: string;
  tahunPelajaran: string;
  kotaTanggal: string;
  waliKelasNama: string;
  waliKelasNip: string;
  kepalaSekolahNama: string;
  kepalaSekolahNip: string;
  kkmDefault: number;
  classes?: string[];
}

interface PrintOptions {
  showOverallAverageRow: boolean;
  showQrSignatures: boolean;
  showParentSignLine: boolean;
  paperSize: 'A4' | 'F4';
  reportFormat?: 'sumatif' | 'rapor_akhir';
  fontSize?: number;
}

interface SubjectRecord {
  id: string;
  name: string;
  group: string;
  order: number;
  teacherUsername: string;
  teacherEmail?: string;
  teacherPasswordHash: string;
  teacherName: string;
  teacherNip: string;
}

interface StudentRecord {
  id: string;
  name: string;
  nis: string;
  nisn: string;
  kelas: string;
  namaSekolah?: string;
  alamatSekolah?: string;
  fase?: string;
  semester?: string;
  tahunPelajaran?: string;
  enrolledSubjectIds: string[];
  scores: Record<string, number[]>;
  finalScores?: Record<string, number>;
  competencyNotes?: Record<string, string>;
  attendance: {
    sakit: number;
    izin: number;
    tanpaKeterangan: number;
  };
  catatan: string;
  kokurikuler?: string;
  ekstrakurikuler?: Array<{ name: string; description: string }>;
  tanggapanOrangTua?: string;
  lastInputByAccountId?: string;
  lastInputByUsername?: string;
}

interface AdminCredential {
  username: string;
  passwordHash: string;
  displayName: string;
}

interface WaliKelasAccountRecord {
  id: string;
  className: string;
  tahunPelajaran?: string;
  username: string;
  waliEmail?: string;
  passwordHash: string;
  fullName: string;
  nip: string;
}

function normalizeWaliYear(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^(tahun\s*(pelajaran|ajaran)|t\.?\s*a\.?)\s*[:.-]?\s*/i, '')
    .trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^(\d{4})\s*[/\-–]\s*(\d{4})$/);
  if (match) return `${match[1]}/${match[2]}`;
  return cleaned.replace(/\s+/g, ' ').slice(0, 20);
}

function waliYearKey(className: string, tahunPelajaran?: string): string {
  return `${String(className ?? '').trim().toLowerCase()}__${normalizeWaliYear(tahunPelajaran)}`;
}

type PersonalAccountStatusValue = 'admin' | 'walikelas' | 'guru_mapel' | 'siswa';

function sanitizeAccountStatus(raw: unknown): PersonalAccountStatusValue | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (cleaned === 'admin' || cleaned === 'administrator') return 'admin';
  if (cleaned === 'walikelas' || cleaned === 'wali_kelas') return 'walikelas';
  if (cleaned === 'guru_mapel' || cleaned === 'gurumapel' || cleaned === 'guru') return 'guru_mapel';
  if (cleaned === 'siswa' || cleaned === 'murid' || cleaned === 'peserta_didik') return 'siswa';
  return undefined;
}

interface InputRaporAccountRecord {
  id: string;
  username: string;
  email?: string;
  passwordHash: string;
  fullName: string;
  note?: string;
  accountStatus?: PersonalAccountStatusValue;
  waliClassName?: string;
  active: boolean;
}

interface InputRaporSubjectScoreEntryRecord {
  subjectId: string;
  subjectName: string;
  finalScore?: number;
  competencyNote?: string;
}

interface InputRaporEntryRecord {
  id: string;
  accountId: string;
  accountUsername: string;
  accountName: string;
  studentId: string;
  studentName: string;
  nis: string;
  nisn?: string;
  kelas: string;
  semester?: string;
  tahunPelajaran?: string;
  filledSubjectsCount: number;
  averageFinalScore?: number;
  enrolledSubjectIds?: string[];
  subjectEntries?: InputRaporSubjectScoreEntryRecord[];
  kokurikuler?: string;
  ekstrakurikuler?: Array<{ name: string; description: string }>;
  tanggapanOrangTua?: string;
  sakit: number;
  izin: number;
  tanpaKeterangan: number;
  catatan: string;
  source: 'manual' | 'import' | 'sync';
  updatedAt: string;
}

interface GoogleSheetConfigRecord {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  lastSyncedAt: string | null;
  linkedByEmail?: string;
}

interface AppsScriptConfigRecord {
  webAppUrl: string;
  secretKey: string;
  autoSyncEnabled: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  lastSyncedAt: string | null;
  lastSyncSummary?: string | null;
  lastSyncError?: string | null;
}

interface PendingTeacherScoreSync {
  studentId: string;
  subjectId: string;
  scores: number[];
  updatedAt: string;
}

interface PendingWaliNoteSync {
  studentId: string;
  attendance: {
    sakit: number;
    izin: number;
    tanpaKeterangan: number;
  };
  catatan: string;
  updatedAt: string;
}

interface PendingInputRaporStudentSync {
  student: StudentRecord;
  accountId?: string;
  username?: string;
  displayName?: string;
  updatedAt: string;
}

interface StoreData {
  adminAccount: AdminCredential | null;
  school: SchoolConfig;
  printOptions: PrintOptions;
  subjects: SubjectRecord[];
  students: StudentRecord[];
  waliKelasAccounts?: WaliKelasAccountRecord[];
  inputRaporAccounts?: InputRaporAccountRecord[];
  inputRaporEntries?: InputRaporEntryRecord[];
  googleSheetConfig?: GoogleSheetConfigRecord | null;
  appsScriptConfig?: AppsScriptConfigRecord | null;
  pendingTeacherScores?: PendingTeacherScoreSync[];
  pendingWaliNotes?: PendingWaliNoteSync[];
  pendingInputRaporStudents?: PendingInputRaporStudentSync[];
}

interface AuthSessionPayload {
  role: 'admin' | 'teacher' | 'walikelas' | 'input_rapor';
  username: string;
  displayName: string;
  subjectIds: string[];
  managedClasses?: string[];
  nip?: string;
  accountId?: string;
  accountStatus?: PersonalAccountStatusValue;
  waliClassName?: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: AuthSessionPayload;
}

// --- Password Hashing (scrypt + PBKDF2-SHA256 + timingSafeEqual) ---
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash) return false;
  if (storedHash.startsWith('pbkdf2_sha256$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = Number.parseInt(parts[1], 10);
    const saltHex = parts[2];
    const hashHex = parts[3];
    if (
      !Number.isFinite(iterations) ||
      iterations < 1000 ||
      iterations > 500000 ||
      !/^[0-9a-fA-F]+$/.test(saltHex) ||
      !/^[0-9a-fA-F]+$/.test(hashHex) ||
      saltHex.length % 2 !== 0 ||
      hashHex.length % 2 !== 0
    ) {
      return false;
    }
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.pbkdf2Sync(password, salt, iterations, expected.length, 'sha256');
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  }
  if (!storedHash.includes(':')) return false;
  const [salt, hashHex] = storedHash.split(':');
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

async function fetchWaliCredentialFromFirestore(username: string): Promise<{
  username: string;
  passwordHash: string;
  classNames: string[];
  displayName: string;
} | null> {
  if (!firebaseProjectId || !/^[a-z0-9._-]{3,40}$/.test(username)) {
    return null;
  }
  const dbId = firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(dbId)}/documents/waliKelasCredentials/${encodeURIComponent(username)}`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const docJson = (await resp.json()) as {
      fields?: {
        username?: { stringValue?: string };
        passwordHash?: { stringValue?: string };
        displayName?: { stringValue?: string };
        classNames?: { arrayValue?: { values?: Array<{ stringValue?: string }> } };
      };
    };
    const fields = docJson?.fields;
    const passwordHash = fields?.passwordHash?.stringValue?.trim() ?? '';
    if (!passwordHash) return null;
    const classNames = (fields?.classNames?.arrayValue?.values ?? [])
      .map((v) => v.stringValue?.trim() ?? '')
      .filter(Boolean);
    if (classNames.length === 0) return null;
    return {
      username: fields?.username?.stringValue?.trim().toLowerCase() || username,
      passwordHash,
      classNames,
      displayName:
        fields?.displayName?.stringValue?.trim() || `Wali Kelas ${classNames.join(', ')}`,
    };
  } catch {
    return null;
  }
}

async function fetchTeacherCredentialFromFirestore(username: string): Promise<{
  username: string;
  passwordHash: string;
  subjectIds: string[];
  displayName: string;
} | null> {
  if (!firebaseProjectId || !/^[a-z0-9._-]{3,40}$/.test(username)) {
    return null;
  }
  const dbId = firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(dbId)}/documents/teacherCredentials/${encodeURIComponent(username)}`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const docJson = (await resp.json()) as {
      fields?: {
        username?: { stringValue?: string };
        passwordHash?: { stringValue?: string };
        displayName?: { stringValue?: string };
        subjectIds?: { arrayValue?: { values?: Array<{ stringValue?: string }> } };
      };
    };
    const fields = docJson?.fields;
    const passwordHash = fields?.passwordHash?.stringValue?.trim() ?? '';
    if (!passwordHash) return null;
    const subjectIds = (fields?.subjectIds?.arrayValue?.values ?? [])
      .map((v) => v.stringValue?.trim() ?? '')
      .filter(Boolean);
    if (subjectIds.length === 0) return null;
    return {
      username: fields?.username?.stringValue?.trim().toLowerCase() || username,
      passwordHash,
      subjectIds,
      displayName: fields?.displayName?.stringValue?.trim() || username,
    };
  } catch {
    return null;
  }
}

async function fetchInputRaporCredentialFromFirestore(username: string): Promise<{
  accountId: string;
  username: string;
  passwordHash: string;
  displayName: string;
  accountStatus?: PersonalAccountStatusValue;
  active: boolean;
} | null> {
  if (!firebaseProjectId || !/^[a-z0-9._-]{3,40}$/.test(username)) {
    return null;
  }
  const dbId = firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(dbId)}/documents/inputRaporCredentials/${encodeURIComponent(username)}`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const docJson = (await resp.json()) as {
      fields?: {
        accountId?: { stringValue?: string };
        username?: { stringValue?: string };
        passwordHash?: { stringValue?: string };
        displayName?: { stringValue?: string };
        accountStatus?: { stringValue?: string };
        active?: { booleanValue?: boolean };
      };
    };
    const fields = docJson?.fields;
    const passwordHash = fields?.passwordHash?.stringValue?.trim() ?? '';
    if (!passwordHash) return null;
    const parsedStatus = sanitizeAccountStatus(fields?.accountStatus?.stringValue);
    return {
      accountId: fields?.accountId?.stringValue?.trim() || '',
      username: fields?.username?.stringValue?.trim().toLowerCase() || username,
      passwordHash,
      displayName: fields?.displayName?.stringValue?.trim() || username,
      ...(parsedStatus ? { accountStatus: parsedStatus } : {}),
      active: fields?.active?.booleanValue !== false,
    };
  } catch {
    return null;
  }
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function generateReadablePassword(length = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[crypto.randomInt(0, chars.length)];
  }
  return result;
}

// --- Signed Stateless Bearer Tokens ---
function signToken(payload: Omit<AuthSessionPayload, 'exp'>): string {
  const fullPayload: AuthSessionPayload = {
    ...payload,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): AuthSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(body)
    .digest('base64url');

  if (!constantTimeStringEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AuthSessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (
      parsed.role !== 'admin' &&
      parsed.role !== 'teacher' &&
      parsed.role !== 'walikelas' &&
      parsed.role !== 'input_rapor'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// --- Seed Store Factory ---
const DEFAULT_GROUP = 'A. Kelompok Mata Pelajaran Umum';

function createInitialStore(): StoreData {
  const subjectIds = [
    'pai',
    'pancasila',
    'bindo',
    'bing',
    'mtk',
    'bio',
    'fisika',
    'kimia',
    'geo',
    'sejarah',
    'sosiologi',
    'ekonomi',
    'pjok',
    'pkwu',
    'informatika',
    'mulok',
  ];

  return {
    adminAccount: null,
    school: {
      appName: 'RaporSAS',
      appLogoUrl: '',
      appLogoPreset: 'spreadsheet',
      appLogoColor: 'blue',
      namaSekolah: 'SMA NEGERI 2 PASURUAN',
      alamatSekolah: 'JL. PANGLIMA SUDIRMAN 163',
      kelas: 'X-7',
      fase: 'E',
      semester: '2',
      tahunPelajaran: '2024/2025',
      kotaTanggal: 'Pasuruan, 17 April 2025',
      waliKelasNama: 'Ika Hardiana, S.Pd',
      waliKelasNip: '198606182022212050',
      kepalaSekolahNama: 'Drs. Abdul Rokhim, M.Si',
      kepalaSekolahNip: '196606101990031017',
      kkmDefault: 75,
      classes: ['X-7', 'X-8'],
    },
    waliKelasAccounts: [
      {
        id: 'wali_x7',
        className: 'X-7',
        username: 'wali_x7',
        passwordHash: '',
        fullName: 'Ika Hardiana, S.Pd',
        nip: '198606182022212050',
      },
      {
        id: 'wali_x8',
        className: 'X-8',
        username: 'wali_x8',
        passwordHash: '',
        fullName: 'Wali Kelas X-8',
        nip: '',
      },
    ],
    printOptions: {
      showOverallAverageRow: false,
      showQrSignatures: true,
      showParentSignLine: true,
      paperSize: 'A4',
      reportFormat: 'rapor_akhir',
      fontSize: 10.5,
    },
    subjects: [
      { id: 'pai', name: 'Pendidikan Agama Islam dan Budi Pekerti', group: DEFAULT_GROUP, order: 1, teacherUsername: 'guru_pai', teacherPasswordHash: '', teacherName: 'Guru PAI & Budi Pekerti', teacherNip: '' },
      { id: 'pancasila', name: 'Pendidikan Pancasila', group: DEFAULT_GROUP, order: 2, teacherUsername: 'guru_pancasila', teacherPasswordHash: '', teacherName: 'Guru Pendidikan Pancasila', teacherNip: '' },
      { id: 'bindo', name: 'Bahasa Indonesia', group: DEFAULT_GROUP, order: 3, teacherUsername: 'guru_bindo', teacherPasswordHash: '', teacherName: 'Guru Bahasa Indonesia', teacherNip: '' },
      { id: 'bing', name: 'Bahasa Inggris', group: DEFAULT_GROUP, order: 4, teacherUsername: 'guru_bing', teacherPasswordHash: '', teacherName: 'Guru Bahasa Inggris', teacherNip: '' },
      { id: 'mtk', name: 'Matematika', group: DEFAULT_GROUP, order: 5, teacherUsername: 'guru_mtk', teacherPasswordHash: '', teacherName: 'Guru Matematika', teacherNip: '' },
      { id: 'bio', name: 'Biologi', group: DEFAULT_GROUP, order: 6, teacherUsername: 'guru_bio', teacherPasswordHash: '', teacherName: 'Guru Biologi', teacherNip: '' },
      { id: 'fisika', name: 'Fisika', group: DEFAULT_GROUP, order: 7, teacherUsername: 'guru_fisika', teacherPasswordHash: '', teacherName: 'Guru Fisika', teacherNip: '' },
      { id: 'kimia', name: 'Kimia', group: DEFAULT_GROUP, order: 8, teacherUsername: 'guru_kimia', teacherPasswordHash: '', teacherName: 'Guru Kimia', teacherNip: '' },
      { id: 'geo', name: 'Geografi', group: DEFAULT_GROUP, order: 9, teacherUsername: 'guru_geo', teacherPasswordHash: '', teacherName: 'Guru Geografi', teacherNip: '' },
      { id: 'sejarah', name: 'Sejarah', group: DEFAULT_GROUP, order: 10, teacherUsername: 'guru_sejarah', teacherPasswordHash: '', teacherName: 'Guru Sejarah', teacherNip: '' },
      { id: 'sosiologi', name: 'Sosiologi', group: DEFAULT_GROUP, order: 11, teacherUsername: 'guru_sosiologi', teacherPasswordHash: '', teacherName: 'Guru Sosiologi', teacherNip: '' },
      { id: 'ekonomi', name: 'Ekonomi', group: DEFAULT_GROUP, order: 12, teacherUsername: 'guru_ekonomi', teacherPasswordHash: '', teacherName: 'Guru Ekonomi', teacherNip: '' },
      { id: 'pjok', name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan', group: DEFAULT_GROUP, order: 13, teacherUsername: 'guru_pjok', teacherPasswordHash: '', teacherName: 'Guru PJOK', teacherNip: '' },
      { id: 'pkwu', name: 'Prakarya dan Kewirausahaan', group: DEFAULT_GROUP, order: 14, teacherUsername: 'guru_pkwu', teacherPasswordHash: '', teacherName: 'Guru PKWU', teacherNip: '' },
      { id: 'informatika', name: 'Informatika', group: DEFAULT_GROUP, order: 15, teacherUsername: 'guru_informatika', teacherPasswordHash: '', teacherName: 'Guru Informatika', teacherNip: '' },
      { id: 'mulok', name: 'Muatan Lokal Bahasa Daerah', group: DEFAULT_GROUP, order: 16, teacherUsername: 'guru_mulok', teacherPasswordHash: '', teacherName: 'Guru Bahasa Daerah', teacherNip: '' },
    ],
    students: [
      {
        id: 'stu-florean',
        name: 'FLOREAN FEBIOLA ARISANDI',
        nis: '13154',
        nisn: '0097890979',
        kelas: 'X-7',
        enrolledSubjectIds: [...subjectIds],
        scores: {
          pai: [82, 85, 85],
          pancasila: [79, 86],
          bindo: [82, 60],
          bing: [82, 84],
          mtk: [80, 70],
          bio: [75, 65],
          fisika: [88, 53, 20],
          kimia: [36.67, 86.67],
          geo: [78, 70, 78, 70],
          sejarah: [65, 5],
          sosiologi: [70, 70],
          ekonomi: [84, 84],
          pjok: [83, 87],
          pkwu: [75, 75],
          informatika: [75],
          mulok: [80, 85, 85, 95],
        },
        attendance: { sakit: 8, izin: 0, tanpaKeterangan: 0 },
        catatan: 'Tetap semangat dalam belajar dan terus tingkatkan prestasimu!',
      },
      {
        id: 'stu-alifia',
        name: 'ALIFIA PUTRI RAMADHANI',
        nis: '13142',
        nisn: '0094128831',
        kelas: 'X-7',
        enrolledSubjectIds: [...subjectIds],
        scores: {
          pai: [88, 90, 89],
          pancasila: [85, 87],
          bindo: [86, 84],
          bing: [88, 90],
          mtk: [82, 86],
          bio: [84, 85],
          fisika: [78, 82, 80],
          kimia: [80, 84],
          geo: [85, 86, 84, 85],
          sejarah: [84, 82],
          sosiologi: [86, 88],
          ekonomi: [87, 89],
          pjok: [86, 88],
          pkwu: [84, 86],
          informatika: [88, 90],
          mulok: [84, 86, 85, 88],
        },
        attendance: { sakit: 1, izin: 0, tanpaKeterangan: 0 },
        catatan: 'Prestasi akademik sangat baik dan konsisten. Pertahankan semangat belajarmu!',
      },
      {
        id: 'stu-bagas',
        name: 'BAGAS PRATAMA WIJAYA',
        nis: '13148',
        nisn: '0095517204',
        kelas: 'X-7',
        enrolledSubjectIds: [...subjectIds],
        scores: {
          pai: [80, 82, 84],
          pancasila: [78, 80],
          bindo: [76, 78],
          bing: [74, 76],
          mtk: [72, 78],
          bio: [75, 77],
          fisika: [70, 76, 74],
          kimia: [72, 75],
          geo: [78, 80, 76, 78],
          sejarah: [75, 77],
          sosiologi: [78, 80],
          ekonomi: [76, 78],
          pjok: [88, 90],
          pkwu: [80, 82],
          informatika: [84, 86],
          mulok: [78, 80, 80, 82],
        },
        attendance: { sakit: 2, izin: 1, tanpaKeterangan: 0 },
        catatan: 'Perkembangan belajar sudah baik, tingkatkan latihan soal pada mata pelajaran eksakta.',
      },
      {
        id: 'stu-dimas',
        name: 'DIMAS SAPUTRA PRATAMA',
        nis: '13201',
        nisn: '0098112233',
        kelas: 'X-8',
        enrolledSubjectIds: [...subjectIds],
        scores: {
          pai: [85, 87, 86],
          pancasila: [82, 84],
          bindo: [80, 82],
          bing: [78, 80],
          mtk: [84, 88],
          bio: [80, 82],
          fisika: [76, 80, 78],
          kimia: [78, 82],
          geo: [82, 84, 80, 82],
          sejarah: [80, 82],
          sosiologi: [81, 83],
          ekonomi: [84, 86],
          pjok: [88, 90],
          pkwu: [82, 84],
          informatika: [86, 88],
          mulok: [82, 84, 84, 86],
        },
        attendance: { sakit: 0, izin: 1, tanpaKeterangan: 0 },
        catatan: 'Aktif berdiskusi di kelas dan menjaga konsistensi belajar.',
      },
      {
        id: 'stu-nadia',
        name: 'NADIA KUSUMA WARDANI',
        nis: '13202',
        nisn: '0098112244',
        kelas: 'X-8',
        enrolledSubjectIds: [...subjectIds],
        scores: {
          pai: [90, 92, 91],
          pancasila: [88, 90],
          bindo: [89, 91],
          bing: [90, 92],
          mtk: [86, 88],
          bio: [87, 89],
          fisika: [84, 86, 85],
          kimia: [85, 87],
          geo: [88, 90, 88, 90],
          sejarah: [86, 88],
          sosiologi: [89, 91],
          ekonomi: [90, 92],
          pjok: [86, 88],
          pkwu: [88, 90],
          informatika: [91, 93],
          mulok: [88, 90, 90, 92],
        },
        attendance: { sakit: 1, izin: 0, tanpaKeterangan: 0 },
        catatan: 'Capaian belajar sangat baik di seluruh mata pelajaran.',
      },
    ],
    appsScriptConfig: isValidAppsScriptWebAppUrl(DEFAULT_APPS_SCRIPT_WEB_APP_URL)
      ? {
          webAppUrl: DEFAULT_APPS_SCRIPT_WEB_APP_URL,
          secretKey: '',
          autoSyncEnabled: true,
          lastSyncedAt: null,
        }
      : null,
  };
}

const DEFAULT_APPS_SCRIPT_WEB_APP_URL =
  process.env.APPS_SCRIPT_WEB_APP_URL?.trim() ||
  'https://script.google.com/macros/s/AKfycbwu1jsjZ4MLjHPcRsrge1Ns4xmhB4hoaU2Ne2VOb5ZuDQ1Nl59DqwLJ8POPvo8tr6DxJg/exec';

function isFallbackPersonalAccountId(id: string, username: string): boolean {
  const cleanId = id.trim().toLowerCase();
  const cleanUser = username.trim().toLowerCase();
  return !cleanId || (Boolean(cleanUser) && cleanId === `irap_${cleanUser}`);
}

function pickCanonicalAccountId(idA: string, idB: string, username: string): string {
  const a = idA.trim();
  const b = idB.trim();
  if (!a) return b || `irap_${username.trim().toLowerCase()}`;
  if (!b) return a;
  const aFallback = isFallbackPersonalAccountId(a, username);
  const bFallback = isFallbackPersonalAccountId(b, username);
  if (aFallback && !bFallback) return b;
  if (!aFallback && bFallback) return a;
  return a;
}

function readStore(): StoreData {
  if (!fs.existsSync(STORE_DIR)) {
    fs.mkdirSync(STORE_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    writeStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StoreData;
    if (
      parsed.appsScriptConfig === undefined &&
      isValidAppsScriptWebAppUrl(DEFAULT_APPS_SCRIPT_WEB_APP_URL)
    ) {
      parsed.appsScriptConfig = {
        webAppUrl: DEFAULT_APPS_SCRIPT_WEB_APP_URL,
        secretKey: '',
        autoSyncEnabled: true,
        lastSyncedAt: null,
      };
    }
    return parsed;
  } catch {
    const initial = createInitialStore();
    writeStore(initial);
    return initial;
  }
}

function writeStore(data: StoreData): void {
  if (!fs.existsSync(STORE_DIR)) {
    fs.mkdirSync(STORE_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// --- Sanitization Helpers ---
function sanitizeStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

function sanitizeUsername(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const clean = val.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(clean)) return null;
  return clean;
}

function sanitizeScores(scores: unknown): number[] {
  if (!Array.isArray(scores)) return [];
  return scores
    .filter((n): n is number => typeof n === 'number' && !Number.isNaN(n) && Number.isFinite(n))
    .map((n) => Number(Math.max(0, Math.min(100, n)).toFixed(2)))
    .slice(0, 20);
}

function sanitizeFinalScores(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, number> = {};
  for (const [subId, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof val === 'number' && !Number.isNaN(val) && Number.isFinite(val)) {
      result[subId] = Number(Math.max(0, Math.min(100, val)).toFixed(2));
    }
  }
  return result;
}

function sanitizeCompetencyNotes(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [subId, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleaned = sanitizeStr(val, 1000, '');
    if (cleaned) {
      result[subId] = cleaned;
    }
  }
  return result;
}

function sanitizeEkstrakurikuler(raw: unknown): Array<{ name: string; description: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      name: sanitizeStr(item.name, 120, ''),
      description: sanitizeStr(item.description, 300, ''),
    }))
    .filter((item) => Boolean(item.name || item.description))
    .slice(0, 10);
}

function sanitizeFontSize(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 10.5;
  const clamped = Math.max(8.5, Math.min(13, num));
  return Math.round(clamped * 2) / 2;
}

const KNOWN_RAPOR_SUBJECT_NAMES: Record<string, string> = {
  pai: 'Pendidikan Agama Islam dan Budi Pekerti',
  pancasila: 'Pendidikan Pancasila',
  bindo: 'Bahasa Indonesia',
  mtk: 'Matematika',
  bing: 'Bahasa Inggris',
  pjok: 'Pendidikan Jasmani, Olahraga, dan Kesehatan',
  sejarah: 'Sejarah',
  seni_budaya: 'Seni dan Budaya',
  mulok: 'Muatan Lokal Bahasa Daerah',
  sosiologi: 'Sosiologi',
  ekonomi: 'Ekonomi',
  bindo_lanjut: 'Bahasa Indonesia Tingkat Lanjut',
  bing_lanjut: 'Bahasa Inggris Tingkat Lanjut',
  pkwu: 'Prakarya dan Kewirausahaan',
  bio: 'Biologi',
  fisika: 'Fisika',
  kimia: 'Kimia',
  geo: 'Geografi',
  informatika: 'Informatika',
  sejarah_lanjut: 'Sejarah Tingkat Lanjut',
};

function sanitizeSubjectEntriesList(raw: unknown): InputRaporSubjectScoreEntryRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: InputRaporSubjectScoreEntryRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const subjectId = sanitizeStr(obj.subjectId, 128, '');
    const subjectName = sanitizeStr(obj.subjectName, 120, '');
    if (!subjectId || !subjectName) continue;
    const finalVal =
      typeof obj.finalScore === 'number' && !Number.isNaN(obj.finalScore) && Number.isFinite(obj.finalScore)
        ? Number(Math.max(0, Math.min(100, obj.finalScore)).toFixed(2))
        : undefined;
    const competencyNote = sanitizeStr(obj.competencyNote, 1000, '');
    out.push({
      subjectId,
      subjectName,
      ...(finalVal !== undefined ? { finalScore: finalVal } : {}),
      competencyNote,
    });
    if (out.length >= 40) break;
  }
  return out;
}

function safeDecodeParam(raw: unknown): string {
  const s = String(raw || '');
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function toClientSubject(s: SubjectRecord) {
  return {
    id: s.id,
    name: s.name,
    group: s.group,
    order: s.order,
    teacherUsername: s.teacherUsername,
    teacherEmail: s.teacherEmail ?? '',
    teacherName: s.teacherName,
    teacherNip: s.teacherNip,
    hasPassword: Boolean(s.teacherPasswordHash),
  };
}

function getAllKnownClasses(store: StoreData): string[] {
  const byLower = new Map<string, string>();
  const add = (raw?: string) => {
    const cleaned = (raw ?? '').trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (!byLower.has(key)) byLower.set(key, cleaned);
  };
  add(store.school.kelas);
  for (const c of store.school.classes ?? []) add(c);
  for (const st of store.students) add(st.kelas);
  for (const w of store.waliKelasAccounts ?? []) add(w.className);
  for (const e of store.inputRaporEntries ?? []) add(e.kelas);
  return Array.from(byLower.values())
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 60);
}

function defaultWaliUsername(className: string): string {
  const slug = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `wali_${slug || 'kelas'}`;
}

function getClientWaliKelasList(store: StoreData) {
  const knownClasses = getAllKnownClasses(store);
  const schoolYear = normalizeWaliYear(store.school.tahunPelajaran);
  const persisted = store.waliKelasAccounts ?? [];
  const list = persisted.map((found) => {
    const yr = normalizeWaliYear(found.tahunPelajaran);
    return {
      id: found.id,
      className: found.className,
      ...(yr ? { tahunPelajaran: yr } : {}),
      username: found.username,
      waliEmail: found.waliEmail ?? '',
      fullName: found.fullName,
      nip: found.nip,
      hasPassword: Boolean(found.passwordHash),
    };
  });

  const coveredClasses = new Set<string>();
  for (const w of persisted) {
    const cls = w.className.trim().toLowerCase();
    const yr = normalizeWaliYear(w.tahunPelajaran);
    if (!yr || yr === schoolYear) {
      coveredClasses.add(cls);
    }
  }

  for (const cls of knownClasses) {
    if (coveredClasses.has(cls.toLowerCase())) continue;
    const isDefaultClass = cls.toLowerCase() === (store.school.kelas || '').trim().toLowerCase();
    const yearSlug = schoolYear.replace(/[^a-z0-9]/g, '');
    list.push({
      id: `wali_${cls.toLowerCase().replace(/[^a-z0-9]/g, '_')}${yearSlug ? `_${yearSlug}` : ''}`,
      className: cls,
      ...(schoolYear ? { tahunPelajaran: schoolYear } : {}),
      username: defaultWaliUsername(cls),
      waliEmail: '',
      fullName: isDefaultClass ? store.school.waliKelasNama : `Wali Kelas ${cls}`,
      nip: isDefaultClass ? store.school.waliKelasNip : '',
      hasPassword: false,
    });
  }
  return list;
}

function toClientInputRaporAccount(acc: InputRaporAccountRecord) {
  const accountStatus = sanitizeAccountStatus(acc.accountStatus);
  const waliClassName = accountStatus === 'walikelas' ? sanitizeStr(acc.waliClassName, 30, '') : '';
  return {
    id: acc.id,
    username: acc.username,
    email: acc.email ?? '',
    fullName: acc.fullName,
    note: acc.note ?? '',
    ...(accountStatus ? { accountStatus } : {}),
    ...(waliClassName ? { waliClassName } : {}),
    active: acc.active !== false,
    hasPassword: Boolean(acc.passwordHash),
  };
}

function getClientInputRaporList(store: StoreData) {
  return (store.inputRaporAccounts ?? [])
    .map(toClientInputRaporAccount)
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

function countFilledStudentSubjects(st: StudentRecord): number {
  const filled = new Set<string>();
  for (const [subId, arr] of Object.entries(st.scores ?? {})) {
    if (Array.isArray(arr) && arr.length > 0) filled.add(subId);
  }
  for (const [subId, val] of Object.entries(st.finalScores ?? {})) {
    if (typeof val === 'number' && Number.isFinite(val)) filled.add(subId);
  }
  for (const [subId, note] of Object.entries(st.competencyNotes ?? {})) {
    if (typeof note === 'string' && note.trim()) filled.add(subId);
  }
  return Math.max(0, Math.min(40, filled.size));
}

function resolveOperatorAccountMeta(
  store: StoreData,
  authUser: AuthSessionPayload
): { id: string; username: string; fullName: string } | null {
  if (authUser.role !== 'input_rapor') return null;
  const lowerUser = authUser.username.trim().toLowerCase();
  const candidates = (store.inputRaporAccounts ?? []).filter(
    (acc) =>
      (authUser.accountId && acc.id === authUser.accountId) ||
      acc.username.trim().toLowerCase() === lowerUser
  );
  if (candidates.length > 0) {
    const preferred =
      candidates.find((acc) => !isFallbackPersonalAccountId(acc.id, acc.username)) ??
      candidates[0];
    return {
      id: preferred.id,
      username: preferred.username,
      fullName: preferred.fullName || authUser.displayName,
    };
  }
  return {
    id: authUser.accountId || `irap_${lowerUser}`,
    username: lowerUser,
    fullName: authUser.displayName,
  };
}

function buildServerSubjectEntries(
  store: StoreData,
  student: StudentRecord
): { subjectEntries: InputRaporSubjectScoreEntryRecord[]; averageFinalScore?: number } {
  const nameMap = new Map<string, string>(Object.entries(KNOWN_RAPOR_SUBJECT_NAMES));
  for (const subj of store.subjects) {
    nameMap.set(subj.id, subj.name);
  }
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const subj of store.subjects) {
    if (!seen.has(subj.id)) {
      seen.add(subj.id);
      orderedIds.push(subj.id);
    }
  }
  for (const id of Object.keys(KNOWN_RAPOR_SUBJECT_NAMES)) {
    if (!seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }
  for (const id of [
    ...Object.keys(student.finalScores ?? {}),
    ...Object.keys(student.competencyNotes ?? {}),
  ]) {
    if (!seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }

  const subjectEntries: InputRaporSubjectScoreEntryRecord[] = [];
  let sum = 0;
  let count = 0;
  for (const subId of orderedIds) {
    const rawScore = student.finalScores?.[subId];
    const finalScore =
      typeof rawScore === 'number' && !Number.isNaN(rawScore) && Number.isFinite(rawScore)
        ? Number(Math.max(0, Math.min(100, rawScore)).toFixed(2))
        : undefined;
    const note = sanitizeStr(student.competencyNotes?.[subId], 1000, '');
    if (finalScore === undefined && !note) continue;
    if (finalScore !== undefined) {
      sum += finalScore;
      count += 1;
    }
    subjectEntries.push({
      subjectId: subId,
      subjectName: sanitizeStr(nameMap.get(subId), 120, subId),
      ...(finalScore !== undefined ? { finalScore } : {}),
      competencyNote: note,
    });
    if (subjectEntries.length >= 40) break;
  }

  return {
    subjectEntries,
    averageFinalScore: count > 0 ? Number((sum / count).toFixed(2)) : undefined,
  };
}

function upsertServerInputRaporEntry(
  store: StoreData,
  accountMeta: { id: string; username: string; fullName: string },
  student: StudentRecord,
  source: 'manual' | 'import' | 'sync',
  updatedAt: string
) {
  const entries = Array.isArray(store.inputRaporEntries) ? [...store.inputRaporEntries] : [];
  const filtered = entries.filter(
    (e) => !(e.accountId === accountMeta.id && e.studentId === student.id)
  );
  const { subjectEntries, averageFinalScore } = buildServerSubjectEntries(store, student);
  const enrolledSubjectIds = Array.isArray(student.enrolledSubjectIds)
    ? student.enrolledSubjectIds.map(String).filter(Boolean).slice(0, 40)
    : [];
  const kokurikuler = sanitizeStr(student.kokurikuler, 1500, '');
  const ekstrakurikuler = sanitizeEkstrakurikuler(student.ekstrakurikuler);
  const tanggapanOrangTua = sanitizeStr(student.tanggapanOrangTua, 500, '');

  filtered.unshift({
    id: `${accountMeta.id}__${student.id}`,
    accountId: accountMeta.id,
    accountUsername: accountMeta.username,
    accountName: accountMeta.fullName,
    studentId: student.id,
    studentName: student.name,
    nis: student.nis,
    ...(student.nisn ? { nisn: student.nisn } : {}),
    kelas: student.kelas,
    ...(student.semester || store.school.semester
      ? { semester: student.semester || store.school.semester }
      : {}),
    ...(student.tahunPelajaran || store.school.tahunPelajaran
      ? { tahunPelajaran: student.tahunPelajaran || store.school.tahunPelajaran }
      : {}),
    filledSubjectsCount: countFilledStudentSubjects(student),
    ...(averageFinalScore !== undefined ? { averageFinalScore } : {}),
    ...(enrolledSubjectIds.length > 0 ? { enrolledSubjectIds } : {}),
    ...(subjectEntries.length > 0 ? { subjectEntries } : {}),
    ...(kokurikuler ? { kokurikuler } : {}),
    ...(ekstrakurikuler.length > 0 ? { ekstrakurikuler } : {}),
    ...(tanggapanOrangTua ? { tanggapanOrangTua } : {}),
    sakit: student.attendance?.sakit ?? 0,
    izin: student.attendance?.izin ?? 0,
    tanpaKeterangan: student.attendance?.tanpaKeterangan ?? 0,
    catatan: student.catatan ?? '',
    source,
    updatedAt,
  });
  store.inputRaporEntries = filtered;
}

function isValidAppsScriptWebAppUrl(raw: string): boolean {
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

function ensurePersonalAccountInStore(
  store: StoreData,
  operatorMeta: { id: string; username: string; fullName: string } | null
): void {
  if (!operatorMeta || !operatorMeta.username) return;
  if (!Array.isArray(store.inputRaporAccounts)) store.inputRaporAccounts = [];
  const lowerUser = operatorMeta.username.trim().toLowerCase();
  const existingIdx = store.inputRaporAccounts.findIndex(
    (a) => a.id === operatorMeta.id || a.username.trim().toLowerCase() === lowerUser
  );
  if (existingIdx === -1) {
    store.inputRaporAccounts.push({
      id: operatorMeta.id,
      username: lowerUser,
      email: '',
      passwordHash: '',
      fullName: sanitizeStr(operatorMeta.fullName, 100, operatorMeta.username),
      note: 'Tersimpan otomatis dari akun personal',
      active: true,
    });
    return;
  }
  const existing = store.inputRaporAccounts[existingIdx];
  const canonicalId = pickCanonicalAccountId(existing.id, operatorMeta.id, lowerUser);
  if (canonicalId !== existing.id) {
    store.inputRaporAccounts[existingIdx] = {
      ...existing,
      id: canonicalId,
      fullName: existing.fullName || sanitizeStr(operatorMeta.fullName, 100, lowerUser),
    };
  }
}

let appsScriptRelayChain: Promise<void> = Promise.resolve();

async function fetchAppsScriptJson(
  webAppUrl: string,
  payload: Record<string, unknown>,
  timeoutMs = 45000
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(webAppUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await resp.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(
        'Respon dari Google Apps Script bukan JSON valid. Pastikan Deployment disetel "Siapa saja" dan URL berakhiran /exec.'
      );
    }
    if (!resp.ok || parsed.ok === false) {
      throw new Error(
        typeof parsed.error === 'string' && parsed.error
          ? parsed.error
          : `Gagal menghubungi Apps Script (${resp.status}).`
      );
    }
    return parsed;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Koneksi ke Google Apps Script terlalu lama (timeout). Coba ulangi beberapa saat lagi.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function relayPersonalDataToAppsScript(
  storeSnapshot: {
    accountMeta?: { id: string; username: string; fullName: string } | null;
    students: StudentRecord[];
    entries: InputRaporEntryRecord[];
  }
): Promise<{ synced: boolean; error?: string }> {
  let result: { synced: boolean; error?: string } = { synced: false };

  const task = async () => {
    const currentStore = readStore();
    const cfg = currentStore.appsScriptConfig;
    if (!cfg?.webAppUrl || !isValidAppsScriptWebAppUrl(cfg.webAppUrl)) {
      return;
    }
    const secret = cfg.secretKey?.trim() || '';
    try {
      // Load latest full database first so partial personal saves NEVER overwrite existing Sheet rows.
      const loaded = await fetchAppsScriptJson(cfg.webAppUrl, { action: 'load', secret });
      const remoteDb = (loaded.database && typeof loaded.database === 'object'
        ? loaded.database
        : {}) as Record<string, unknown>;

      const remoteSchool =
        remoteDb.school && typeof remoteDb.school === 'object'
          ? ({ ...currentStore.school, ...(remoteDb.school as Record<string, unknown>) } as SchoolConfig)
          : { ...currentStore.school };
      const remotePrintOptions =
        remoteDb.printOptions && typeof remoteDb.printOptions === 'object'
          ? { ...currentStore.printOptions, ...(remoteDb.printOptions as Record<string, unknown>) }
          : currentStore.printOptions;
      const remoteClasses = Array.isArray(remoteDb.classes) ? remoteDb.classes : [];
      const remoteSubjects =
        Array.isArray(remoteDb.subjects) && remoteDb.subjects.length > 0
          ? remoteDb.subjects
          : currentStore.subjects.map(toClientSubject);
      const remoteWali = Array.isArray(remoteDb.waliKelasAccounts)
        ? remoteDb.waliKelasAccounts
        : getClientWaliKelasList(currentStore);

      // Merge inputRaporAccounts by lowercase username, always preferring real account IDs over fallback irap_<username>
      const accMap = new Map<string, Record<string, unknown>>();
      const mergeAccountIntoMap = (raw: Record<string, unknown>) => {
        const rawId = sanitizeStr(raw.id, 128, '');
        const rawUsername = sanitizeStr(raw.username, 40, '').toLowerCase();
        if (!rawId && !rawUsername) return;
        const uname = rawUsername || rawId.replace(/^irap_/i, '').toLowerCase();
        const key = uname || rawId.toLowerCase();
        const candidateId = rawId || `irap_${uname}`;
        const prev = accMap.get(key);
        if (!prev) {
          accMap.set(key, {
            ...raw,
            id: candidateId,
            username: uname || candidateId,
          });
          return;
        }
        const prevId = sanitizeStr(prev.id, 128, '');
        const prevNote = sanitizeStr(prev.note, 200, '');
        const curNote = sanitizeStr(raw.note, 200, '');
        const canonicalId = pickCanonicalAccountId(prevId, candidateId, uname);
        const mergedStatus =
          sanitizeAccountStatus(prev.accountStatus) ?? sanitizeAccountStatus(raw.accountStatus);
        const mergedWaliClass =
          mergedStatus === 'walikelas'
            ? sanitizeStr(prev.waliClassName, 30, '') || sanitizeStr(raw.waliClassName, 30, '')
            : '';
        accMap.set(key, {
          ...prev,
          ...raw,
          id: canonicalId,
          username: uname || prev.username,
          email: sanitizeStr(prev.email, 120, '') || sanitizeStr(raw.email, 120, ''),
          fullName:
            sanitizeStr(prev.fullName, 100, '') ||
            sanitizeStr(raw.fullName, 100, '') ||
            uname,
          note:
            prevNote && !prevNote.toLowerCase().includes('otomatis')
              ? prevNote
              : curNote || prevNote,
          ...(mergedStatus ? { accountStatus: mergedStatus } : {}),
          ...(mergedWaliClass ? { waliClassName: mergedWaliClass } : {}),
          active: prev.active !== false && raw.active !== false,
          hasPassword: Boolean(prev.hasPassword || raw.hasPassword),
        });
      };

      for (const raw of Array.isArray(remoteDb.inputRaporAccounts) ? remoteDb.inputRaporAccounts : []) {
        if (raw && typeof raw === 'object') mergeAccountIntoMap(raw as Record<string, unknown>);
      }
      for (const acc of getClientInputRaporList(currentStore)) {
        mergeAccountIntoMap(acc as unknown as Record<string, unknown>);
      }
      if (storeSnapshot.accountMeta?.username) {
        mergeAccountIntoMap({
          id: storeSnapshot.accountMeta.id,
          username: storeSnapshot.accountMeta.username.toLowerCase(),
          email: '',
          fullName: sanitizeStr(
            storeSnapshot.accountMeta.fullName,
            100,
            storeSnapshot.accountMeta.username
          ),
          note: 'Tersimpan otomatis dari akun personal',
          active: true,
          hasPassword: true,
        });
      }

      const canonicalIdByUsername = new Map<string, string>();
      const canonicalAccByUsername = new Map<string, { id: string; username: string; fullName: string }>();
      for (const [unameKey, acc] of accMap.entries()) {
        const cid = sanitizeStr(acc.id, 128, `irap_${unameKey}`);
        const cname = sanitizeStr(acc.fullName, 100, unameKey);
        const cuser = sanitizeStr(acc.username, 40, unameKey).toLowerCase();
        canonicalIdByUsername.set(cuser, cid);
        canonicalAccByUsername.set(cuser, { id: cid, username: cuser, fullName: cname });
      }
      const resolveCanonicalAccountId = (rawId?: string, rawUsername?: string): string => {
        const uname = (rawUsername ?? '').trim().toLowerCase();
        if (uname && canonicalIdByUsername.has(uname)) {
          return canonicalIdByUsername.get(uname)!;
        }
        const cleanedId = (rawId ?? '').trim();
        if (cleanedId.toLowerCase().startsWith('irap_')) {
          const guessUser = cleanedId.slice(5).toLowerCase();
          if (canonicalIdByUsername.has(guessUser)) {
            return canonicalIdByUsername.get(guessUser)!;
          }
        }
        return cleanedId;
      };

      // Merge students by id / nisn / name+kelas
      const mergedStudents: StudentRecord[] = [];
      const addOrMergeStudent = (incoming: StudentRecord) => {
        if (!incoming?.name) return;
        const incId = incoming.id || '';
        const incNisn = (incoming.nisn ?? '').trim();
        const incName = incoming.name.trim().toUpperCase();
        const incKelas = (incoming.kelas || remoteSchool.kelas || '').trim().toLowerCase();
        let matchIdx = incId ? mergedStudents.findIndex((s) => s.id === incId) : -1;
        if (matchIdx === -1 && incNisn && incNisn !== '-') {
          matchIdx = mergedStudents.findIndex((s) => (s.nisn ?? '').trim() === incNisn);
        }
        if (matchIdx === -1 && incName && incKelas) {
          matchIdx = mergedStudents.findIndex(
            (s) =>
              s.name.trim().toUpperCase() === incName &&
              (s.kelas || '').trim().toLowerCase() === incKelas
          );
        }
        if (matchIdx === -1) {
          const normUser = (incoming.lastInputByUsername ?? '').trim().toLowerCase();
          const normAccId = resolveCanonicalAccountId(incoming.lastInputByAccountId, normUser);
          mergedStudents.push({
            ...incoming,
            ...(normAccId ? { lastInputByAccountId: normAccId } : {}),
            ...(normUser ? { lastInputByUsername: normUser } : {}),
          });
          return;
        }
        const prev = mergedStudents[matchIdx];
        const nextScores = { ...(prev.scores ?? {}) };
        for (const [k, v] of Object.entries(incoming.scores ?? {})) {
          if (Array.isArray(v) && v.length > 0) nextScores[k] = v;
        }
        const nextFinal = { ...(prev.finalScores ?? {}), ...(incoming.finalScores ?? {}) };
        const nextNotes = { ...(prev.competencyNotes ?? {}), ...(incoming.competencyNotes ?? {}) };
        const incAtt = incoming.attendance ?? { sakit: 0, izin: 0, tanpaKeterangan: 0 };
        const hasIncAtt = incAtt.sakit > 0 || incAtt.izin > 0 || incAtt.tanpaKeterangan > 0;
        const enrolled = Array.from(
          new Set([
            ...(prev.enrolledSubjectIds ?? []),
            ...(incoming.enrolledSubjectIds ?? []),
            ...Object.keys(nextFinal),
            ...Object.keys(nextNotes),
          ])
        ).slice(0, 40);
        const rawLastUser = (incoming.lastInputByUsername || prev.lastInputByUsername || '').trim().toLowerCase();
        const rawLastAccId = incoming.lastInputByAccountId || prev.lastInputByAccountId || '';
        const canonicalLastAccId = resolveCanonicalAccountId(rawLastAccId, rawLastUser);
        mergedStudents[matchIdx] = {
          ...prev,
          ...incoming,
          id: prev.id || incoming.id,
          nis: incoming.nis && incoming.nis !== '-' ? incoming.nis : prev.nis,
          nisn: incoming.nisn || prev.nisn,
          scores: nextScores,
          ...(Object.keys(nextFinal).length > 0 ? { finalScores: nextFinal } : {}),
          ...(Object.keys(nextNotes).length > 0 ? { competencyNotes: nextNotes } : {}),
          enrolledSubjectIds: enrolled.length > 0 ? enrolled : prev.enrolledSubjectIds,
          attendance: hasIncAtt ? incAtt : prev.attendance,
          catatan: incoming.catatan || prev.catatan,
          kokurikuler: incoming.kokurikuler || prev.kokurikuler,
          tanggapanOrangTua: incoming.tanggapanOrangTua || prev.tanggapanOrangTua,
          ekstrakurikuler:
            incoming.ekstrakurikuler && incoming.ekstrakurikuler.length > 0
              ? incoming.ekstrakurikuler
              : prev.ekstrakurikuler,
          lastInputByAccountId: canonicalLastAccId || undefined,
          lastInputByUsername: rawLastUser || undefined,
        };
      };

      for (const rawStu of Array.isArray(remoteDb.students) ? remoteDb.students : []) {
        if (rawStu && typeof rawStu === 'object') {
          addOrMergeStudent(rawStu as StudentRecord);
        }
      }
      for (const localStu of storeSnapshot.students) {
        addOrMergeStudent(localStu);
      }

      // Merge inputRaporEntries keyed by canonical username (or ID) + studentId, keeping newest & canonical IDs
      const entryMap = new Map<string, InputRaporEntryRecord>();
      const addEntry = (e: InputRaporEntryRecord) => {
        if (!e?.studentId) return;
        const rawUser = (e.accountUsername || '').trim().toLowerCase();
        const canonicalId = resolveCanonicalAccountId(e.accountId, rawUser);
        const userFromMap = rawUser || (() => {
          for (const [uname, cid] of canonicalIdByUsername.entries()) {
            if (cid === canonicalId) return uname;
          }
          return '';
        })();
        const accMeta = userFromMap ? canonicalAccByUsername.get(userFromMap) : undefined;
        const normalizedEntry: InputRaporEntryRecord = {
          ...e,
          id: `${canonicalId || userFromMap || 'op'}__${e.studentId}`,
          accountId: canonicalId || e.accountId,
          accountUsername: userFromMap || e.accountUsername,
          accountName: e.accountName || accMeta?.fullName || userFromMap || '',
        };
        const key = `${(userFromMap || canonicalId || 'op').toLowerCase()}__${e.studentId}`;
        const prev = entryMap.get(key);
        if (!prev || (normalizedEntry.updatedAt ?? '') >= (prev.updatedAt ?? '')) {
          entryMap.set(key, normalizedEntry);
        }
      };
      for (const rawE of Array.isArray(remoteDb.inputRaporEntries) ? remoteDb.inputRaporEntries : []) {
        if (rawE && typeof rawE === 'object') addEntry(rawE as InputRaporEntryRecord);
      }
      for (const localE of storeSnapshot.entries) {
        addEntry(localE);
      }

      // Ensure every student attributed to a personal account has a corresponding inputRaporEntry
      const nowIso = new Date().toISOString();
      for (const st of mergedStudents) {
        const uname = (st.lastInputByUsername ?? '').trim().toLowerCase();
        const accId = resolveCanonicalAccountId(st.lastInputByAccountId, uname);
        if (!uname && !accId) continue;
        const key = `${(uname || accId).toLowerCase()}__${st.id}`;
        if (entryMap.has(key)) continue;
        const accMeta = uname ? canonicalAccByUsername.get(uname) : undefined;
        const { subjectEntries, averageFinalScore } = buildServerSubjectEntries(currentStore, st);
        entryMap.set(key, {
          id: `${accId || uname}__${st.id}`,
          accountId: accId || `irap_${uname}`,
          accountUsername: uname || accMeta?.username || accId,
          accountName: accMeta?.fullName || uname || accId,
          studentId: st.id,
          studentName: st.name,
          nis: st.nis,
          ...(st.nisn ? { nisn: st.nisn } : {}),
          kelas: st.kelas,
          ...(st.semester || remoteSchool.semester ? { semester: st.semester || remoteSchool.semester } : {}),
          ...(st.tahunPelajaran || remoteSchool.tahunPelajaran
            ? { tahunPelajaran: st.tahunPelajaran || remoteSchool.tahunPelajaran }
            : {}),
          filledSubjectsCount: countFilledStudentSubjects(st),
          ...(averageFinalScore !== undefined ? { averageFinalScore } : {}),
          ...(st.enrolledSubjectIds?.length ? { enrolledSubjectIds: st.enrolledSubjectIds } : {}),
          ...(subjectEntries.length > 0 ? { subjectEntries } : {}),
          ...(st.kokurikuler ? { kokurikuler: st.kokurikuler } : {}),
          ...(st.ekstrakurikuler?.length ? { ekstrakurikuler: st.ekstrakurikuler } : {}),
          ...(st.tanggapanOrangTua ? { tanggapanOrangTua: st.tanggapanOrangTua } : {}),
          sakit: st.attendance?.sakit ?? 0,
          izin: st.attendance?.izin ?? 0,
          tanpaKeterangan: st.attendance?.tanpaKeterangan ?? 0,
          catatan: st.catatan ?? '',
          source: 'sync',
          updatedAt: nowIso,
        });
      }

      const classSet = new Set<string>(Array.isArray(remoteSchool.classes) ? remoteSchool.classes : []);
      for (const c of currentStore.school.classes ?? []) {
        if (c?.trim()) classSet.add(c.trim());
      }
      for (const st of mergedStudents) {
        if (st.kelas?.trim()) classSet.add(st.kelas.trim());
      }
      remoteSchool.classes = Array.from(classSet).sort((a, b) => a.localeCompare(b));

      const syncRes = await fetchAppsScriptJson(cfg.webAppUrl, {
        action: 'sync',
        secret,
        source: 'auto',
        database: {
          school: remoteSchool,
          printOptions: remotePrintOptions,
          classes: remoteClasses,
          subjects: remoteSubjects,
          waliKelasAccounts: remoteWali,
          inputRaporAccounts: Array.from(accMap.values()),
          students: mergedStudents,
          inputRaporEntries: Array.from(entryMap.values()),
        },
      });

      const refreshedStore = readStore();
      if (refreshedStore.appsScriptConfig) {
        const syncedAt =
          typeof syncRes.syncedAt === 'string' && syncRes.syncedAt
            ? syncRes.syncedAt
            : new Date().toISOString();
        refreshedStore.appsScriptConfig = {
          ...refreshedStore.appsScriptConfig,
          spreadsheetTitle:
            typeof syncRes.spreadsheetTitle === 'string'
              ? syncRes.spreadsheetTitle
              : refreshedStore.appsScriptConfig.spreadsheetTitle,
          spreadsheetUrl:
            typeof syncRes.spreadsheetUrl === 'string'
              ? syncRes.spreadsheetUrl
              : refreshedStore.appsScriptConfig.spreadsheetUrl,
          lastSyncedAt: syncedAt,
          lastSyncSummary: `${mergedStudents.length} siswa · ${accMap.size} akun personal · ${entryMap.size} entri personal`,
          lastSyncError: null,
        };
        writeStore(refreshedStore);
      }
      result = { synced: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal meneruskan data akun personal ke Google Sheets.';
      console.warn('[AppsScript Relay]', msg);
      const refreshedStore = readStore();
      if (refreshedStore.appsScriptConfig) {
        refreshedStore.appsScriptConfig = {
          ...refreshedStore.appsScriptConfig,
          lastSyncError: msg,
        };
        writeStore(refreshedStore);
      }
      result = { synced: false, error: msg };
    }
  };

  appsScriptRelayChain = appsScriptRelayChain.then(task, task);
  await appsScriptRelayChain;
  return result;
}

async function checkFirestoreDocExistsWithUserToken(
  idToken: string,
  collectionPath: 'admins' | 'adminEmails',
  docId: string
): Promise<boolean> {
  if (!firebaseProjectId || !firestoreDatabaseId || !docId) return false;
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodeURIComponent(
    firestoreDatabaseId
  )}/documents/${collectionPath}/${encodeURIComponent(docId)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(endpoint, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    return resp.status === 200;
  } catch {
    return false;
  }
}

async function isVerifiedFirebaseAdmin(
  idToken: string,
  decoded: { uid?: string; email?: string; email_verified?: boolean } | null
): Promise<boolean> {
  const email = (decoded?.email ?? '').trim().toLowerCase();
  if (!decoded?.email_verified || !email) return false;
  if (email === ADMIN_GOOGLE_EMAIL) return true;
  if (decoded.uid && (await checkFirestoreDocExistsWithUserToken(idToken, 'admins', decoded.uid))) {
    return true;
  }
  return checkFirestoreDocExistsWithUserToken(idToken, 'adminEmails', email);
}

// --- Auth Middlewares ---
async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sesi login tidak ditemukan.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    let payload = verifyToken(token);

    // Fallback for serverless instances: verify Firebase ID token directly
    if (!payload && firebaseProjectId) {
      try {
        const decoded = await verifyFirebaseIdToken(token);
        const email = (decoded?.email ?? '').trim().toLowerCase();
        if (await isVerifiedFirebaseAdmin(token, decoded)) {
          const store = readStore();
          payload = {
            role: 'admin',
            username: email,
            displayName: decoded?.name || 'Admin / Wali Kelas',
            subjectIds: store.subjects.map((s) => s.id),
            exp: Date.now() + 60 * 60 * 1000,
          };
        }
      } catch {
        // Invalid Firebase ID token
      }
    }

    if (!payload) {
      res.status(401).json({ error: 'Sesi login telah berakhir. Silakan login kembali.' });
      return;
    }

    // Re-verify teacher subjectIds & walikelas managedClasses dynamically against current store
    if (payload.role === 'teacher') {
      const store = readStore();
      const matchedSubjects = store.subjects
        .filter((s) => s.teacherUsername.toLowerCase() === payload.username.toLowerCase())
        .map((s) => s.id);
      if (matchedSubjects.length > 0) {
        payload.subjectIds = matchedSubjects;
      }
    } else if (payload.role === 'walikelas') {
      const store = readStore();
      const matchedWali = (store.waliKelasAccounts ?? []).filter(
        (w) => w.username.toLowerCase() === payload.username.toLowerCase()
      );
      if (matchedWali.length > 0) {
        payload.managedClasses = Array.from(
          new Set(matchedWali.map((w) => w.className.trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b));
        payload.displayName = matchedWali[0].fullName || payload.displayName;
        payload.nip = matchedWali[0].nip;
      } else {
        payload.managedClasses = Array.isArray(payload.managedClasses)
          ? payload.managedClasses
          : [];
      }
    } else if (payload.role === 'input_rapor') {
      const store = readStore();
      const matched = (store.inputRaporAccounts ?? []).find(
        (acc) =>
          (payload.accountId && acc.id === payload.accountId) ||
          acc.username.toLowerCase() === payload.username.toLowerCase()
      );
      if (matched) {
        if (matched.active === false) {
          res.status(401).json({ error: 'Akun Input Rapor ini telah dinonaktifkan oleh Admin.' });
          return;
        }
        payload.accountId = matched.id;
        payload.displayName = matched.fullName || payload.displayName;
        const matchedStatus = sanitizeAccountStatus(matched.accountStatus);
        if (matchedStatus) {
          payload.accountStatus = matchedStatus;
        }
        if (matchedStatus === 'admin') {
          payload.role = 'admin';
          payload.subjectIds = store.subjects.map((s) => s.id);
        }
        const matchedWaliClass =
          matchedStatus === 'walikelas' ? sanitizeStr(matched.waliClassName, 30, '') : '';
        if (matchedWaliClass) {
          payload.waliClassName = matchedWaliClass;
        }
      }
    }

    req.authUser = payload;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Akses ditolak. Khusus Admin / Wali Kelas.' });
    return;
  }
  next();
}

export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, firebaseConfigured: Boolean(firebaseProjectId) });
  });

  function sanitizeLogoPreset(val: unknown): SchoolConfig['appLogoPreset'] {
    if (
      val === 'spreadsheet' ||
      val === 'graduation' ||
      val === 'book' ||
      val === 'award' ||
      val === 'school' ||
      val === 'shield'
    ) {
      return val;
    }
    return 'spreadsheet';
  }

  function sanitizeLogoColor(val: unknown): SchoolConfig['appLogoColor'] {
    if (
      val === 'blue' ||
      val === 'emerald' ||
      val === 'indigo' ||
      val === 'rose' ||
      val === 'slate' ||
      val === 'amber'
    ) {
      return val;
    }
    return 'blue';
  }

  function sanitizeLogoUrl(val: unknown): string {
    if (typeof val !== 'string') return '';
    const t = val.trim();
    if (!t) return '';
    if (
      t.length <= 300 &&
      (/^https:\/\/.+/i.test(t) || /^\/api\/brand\/logo(\?v=[0-9]+)?$/.test(t))
    ) {
      return t;
    }
    if (
      t.length <= 220000 &&
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(t)
    ) {
      return t;
    }
    return '';
  }

  async function fetchPublicBrandingFromFirestore(): Promise<{
    appName: string;
    appLogoUrl: string;
    appLogoPreset?: string;
    appLogoColor?: string;
  } | null> {
    if (!firebaseProjectId || !firestoreDatabaseId) return null;
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/publicBranding/app`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok) return null;
      const docJson = (await resp.json()) as {
        fields?: {
          appName?: { stringValue?: string };
          appLogoUrl?: { stringValue?: string };
          appLogoPreset?: { stringValue?: string };
          appLogoColor?: { stringValue?: string };
        };
      };
      const f = docJson?.fields;
      if (!f) return null;
      return {
        appName: sanitizeStr(f.appName?.stringValue, 60, 'RaporSAS'),
        appLogoUrl: sanitizeLogoUrl(f.appLogoUrl?.stringValue),
        appLogoPreset: sanitizeLogoPreset(f.appLogoPreset?.stringValue),
        appLogoColor: sanitizeLogoColor(f.appLogoColor?.stringValue),
      };
    } catch {
      return null;
    }
  }

  app.get('/api/brand/logo', (_req: Request, res: Response) => {
    try {
      if (!fs.existsSync(LOGO_FILE_PATH)) {
        res.status(404).end();
        return;
      }
      const buf = fs.readFileSync(LOGO_FILE_PATH);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(buf);
    } catch {
      res.status(404).end();
    }
  });

  // --- Auth Endpoints ---
  app.get('/api/auth/status', async (_req: Request, res: Response) => {
    const store = readStore();
    const envPasscodeActive = Boolean(process.env.ADMIN_PASSCODE?.trim());
    let appName = sanitizeStr(store.school.appName, 60, 'RaporSAS');
    let appLogoUrl = sanitizeLogoUrl(store.school.appLogoUrl);
    let appLogoPreset = sanitizeLogoPreset(store.school.appLogoPreset);
    let appLogoColor = sanitizeLogoColor(store.school.appLogoColor);

    const localLogoMissing =
      !appLogoUrl ||
      (appLogoUrl.startsWith('/api/brand/logo') && !fs.existsSync(LOGO_FILE_PATH));

    if (localLogoMissing) {
      const cloudBrand = await fetchPublicBrandingFromFirestore();
      if (cloudBrand) {
        if (cloudBrand.appName) appName = cloudBrand.appName;
        if (cloudBrand.appLogoUrl) appLogoUrl = cloudBrand.appLogoUrl;
        if (cloudBrand.appLogoPreset) appLogoPreset = sanitizeLogoPreset(cloudBrand.appLogoPreset);
        if (cloudBrand.appLogoColor) appLogoColor = sanitizeLogoColor(cloudBrand.appLogoColor);
      }
    }

    res.json({
      adminClaimed: Boolean(store.adminAccount),
      envPasscodeActive,
      googleLoginAvailable: Boolean(firebaseProjectId),
      appName,
      appLogoUrl,
      appLogoPreset,
      appLogoColor,
    });
  });

  app.post('/api/auth/bootstrap-admin', (req: Request, res: Response) => {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const store = readStore();
    if (envPasscode || store.adminAccount) {
      res.status(403).json({ error: 'Akun Admin sudah terdaftar.' });
      return;
    }

    const username = sanitizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayName = sanitizeStr(req.body?.displayName, 80, 'Admin / Wali Kelas');

    if (!username) {
      res.status(400).json({
        error: 'Username harus 3–40 karakter (huruf kecil, angka, titik, garis bawah, atau strip).',
      });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }

    if (
      store.subjects.some((s) => s.teacherUsername.toLowerCase() === username) ||
      (store.waliKelasAccounts ?? []).some((w) => w.username.toLowerCase() === username) ||
      (store.inputRaporAccounts ?? []).some((a) => a.username.toLowerCase() === username)
    ) {
      res.status(409).json({ error: 'Username sudah dipakai oleh akun lain.' });
      return;
    }

    store.adminAccount = {
      username,
      passwordHash: hashPassword(password),
      displayName,
    };
    writeStore(store);

    const userSession = {
      role: 'admin' as const,
      username,
      displayName,
      subjectIds: store.subjects.map((s) => s.id),
    };
    const token = signToken(userSession);
    res.json({ token, user: userSession });
  });

  app.post('/api/auth/login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawUsername =
        typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!rawUsername || !password) {
        res.status(400).json({ error: 'Masukkan username dan password.' });
        return;
      }

      const store = readStore();
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();

      const adminUsername = store.adminAccount?.username ?? 'admin';
      if (envPasscode && (rawUsername === 'admin' || rawUsername === adminUsername)) {
        if (constantTimeStringEqual(password, envPasscode)) {
          const userSession = {
            role: 'admin' as const,
            username: adminUsername,
            displayName: store.adminAccount?.displayName ?? 'Admin / Wali Kelas',
            subjectIds: store.subjects.map((s) => s.id),
          };
          res.json({ token: signToken(userSession), user: userSession });
          return;
        }
      }

      if (store.adminAccount && rawUsername === store.adminAccount.username) {
        if (verifyPassword(password, store.adminAccount.passwordHash)) {
          const userSession = {
            role: 'admin' as const,
            username: store.adminAccount.username,
            displayName: store.adminAccount.displayName,
            subjectIds: store.subjects.map((s) => s.id),
          };
          res.json({ token: signToken(userSession), user: userSession });
          return;
        }
        res.status(401).json({ error: 'Username atau password salah.' });
        return;
      }

      const matchingSubjects = store.subjects.filter(
        (s) => s.teacherUsername.toLowerCase() === rawUsername && Boolean(s.teacherPasswordHash)
      );

      if (matchingSubjects.length > 0) {
        const valid = matchingSubjects.some((s) => verifyPassword(password, s.teacherPasswordHash));
        if (valid) {
          const primary = matchingSubjects[0];
          const userSession = {
            role: 'teacher' as const,
            username: primary.teacherUsername,
            displayName: primary.teacherName || primary.teacherUsername,
            subjectIds: matchingSubjects.map((s) => s.id),
          };
          res.json({ token: signToken(userSession), user: userSession });
          return;
        }
      }

      const matchingWali = (store.waliKelasAccounts ?? []).filter(
        (w) => w.username.toLowerCase() === rawUsername && Boolean(w.passwordHash)
      );

      if (matchingWali.length > 0) {
        const valid = matchingWali.some((w) => verifyPassword(password, w.passwordHash));
        if (valid) {
          const primary = matchingWali[0];
          const managedClasses = Array.from(
            new Set(matchingWali.map((w) => w.className.trim()).filter(Boolean))
          ).sort((a, b) => a.localeCompare(b));
          const userSession = {
            role: 'walikelas' as const,
            username: primary.username,
            displayName: primary.fullName || `Wali Kelas ${managedClasses.join(', ')}`,
            subjectIds: [] as string[],
            managedClasses,
            nip: primary.nip,
          };
          res.json({ token: signToken(userSession), user: userSession });
          return;
        }
      }

      const matchedInputAcc = (store.inputRaporAccounts ?? []).find(
        (acc) => acc.username.toLowerCase() === rawUsername && Boolean(acc.passwordHash)
      );
      if (matchedInputAcc && verifyPassword(password, matchedInputAcc.passwordHash)) {
        if (matchedInputAcc.active === false) {
          res.status(403).json({ error: 'Akun Input Rapor ini sedang dinonaktifkan oleh Admin.' });
          return;
        }
        const matchedStatus = sanitizeAccountStatus(matchedInputAcc.accountStatus);
        const matchedWaliClass =
          matchedStatus === 'walikelas' ? sanitizeStr(matchedInputAcc.waliClassName, 30, '') : '';
        const isPersonalAdmin = matchedStatus === 'admin';
        const userSession = {
          role: (isPersonalAdmin ? 'admin' : 'input_rapor') as 'admin' | 'input_rapor',
          accountId: matchedInputAcc.id,
          username: matchedInputAcc.username,
          displayName: matchedInputAcc.fullName || matchedInputAcc.username,
          ...(matchedStatus ? { accountStatus: matchedStatus } : {}),
          ...(matchedWaliClass ? { waliClassName: matchedWaliClass } : {}),
          subjectIds: isPersonalAdmin ? store.subjects.map((s) => s.id) : ([] as string[]),
        };
        res.json({ token: signToken(userSession), user: userSession });
        return;
      }

      // Cross-device fallback: verify Guru Mapel, Wali Kelas, or Input Rapor against hashed credential in Cloud Firestore
      const cloudTeacherCred = await fetchTeacherCredentialFromFirestore(rawUsername);
      if (cloudTeacherCred && verifyPassword(password, cloudTeacherCred.passwordHash)) {
        const subjectIdSet = new Set(cloudTeacherCred.subjectIds);
        let updatedLocal = false;
        for (const subj of store.subjects) {
          if (subjectIdSet.has(subj.id)) {
            subj.teacherUsername = cloudTeacherCred.username;
            subj.teacherPasswordHash = cloudTeacherCred.passwordHash;
            updatedLocal = true;
          }
        }
        if (updatedLocal) {
          writeStore(store);
        }
        const matchedLocalSubjs = store.subjects.filter((s) => subjectIdSet.has(s.id));
        const userSession = {
          role: 'teacher' as const,
          username: cloudTeacherCred.username,
          displayName: matchedLocalSubjs[0]?.teacherName || cloudTeacherCred.displayName,
          subjectIds: cloudTeacherCred.subjectIds,
        };
        res.json({ token: signToken(userSession), user: userSession });
        return;
      }

      const cloudCred = await fetchWaliCredentialFromFirestore(rawUsername);
      if (cloudCred && verifyPassword(password, cloudCred.passwordHash)) {
        const localProfile = (store.waliKelasAccounts ?? []).find(
          (w) => w.username.toLowerCase() === cloudCred.username
        );
        const userSession = {
          role: 'walikelas' as const,
          username: cloudCred.username,
          displayName: cloudCred.displayName,
          subjectIds: [] as string[],
          managedClasses: cloudCred.classNames,
          nip: localProfile?.nip ?? '',
        };
        res.json({ token: signToken(userSession), user: userSession });
        return;
      }

      const cloudInputCred = await fetchInputRaporCredentialFromFirestore(rawUsername);
      if (cloudInputCred && verifyPassword(password, cloudInputCred.passwordHash)) {
        if (!cloudInputCred.active) {
          res.status(403).json({ error: 'Akun Input Rapor ini sedang dinonaktifkan oleh Admin.' });
          return;
        }
        const existingLocalAcc = (store.inputRaporAccounts ?? []).find(
          (a) =>
            (cloudInputCred.accountId && a.id === cloudInputCred.accountId) ||
            a.username.toLowerCase() === cloudInputCred.username.toLowerCase()
        );
        const resolvedAccountId =
          cloudInputCred.accountId || existingLocalAcc?.id || `irap_${cloudInputCred.username}`;
        const existingStatus = sanitizeAccountStatus(
          cloudInputCred.accountStatus || existingLocalAcc?.accountStatus
        );
        if (!existingLocalAcc) {
          if (!Array.isArray(store.inputRaporAccounts)) store.inputRaporAccounts = [];
          store.inputRaporAccounts.push({
            id: resolvedAccountId,
            username: cloudInputCred.username,
            email: '',
            passwordHash: cloudInputCred.passwordHash,
            fullName: cloudInputCred.displayName,
            ...(existingStatus ? { accountStatus: existingStatus } : {}),
            active: true,
          });
          writeStore(store);
        } else if (existingStatus && existingLocalAcc.accountStatus !== existingStatus) {
          existingLocalAcc.accountStatus = existingStatus;
          writeStore(store);
        }
        const existingWaliClass =
          existingStatus === 'walikelas' ? sanitizeStr(existingLocalAcc?.waliClassName, 30, '') : '';
        const isPersonalAdmin = existingStatus === 'admin';
        const userSession = {
          role: (isPersonalAdmin ? 'admin' : 'input_rapor') as 'admin' | 'input_rapor',
          accountId: resolvedAccountId,
          username: cloudInputCred.username,
          displayName: existingLocalAcc?.fullName || cloudInputCred.displayName,
          ...(existingStatus ? { accountStatus: existingStatus } : {}),
          ...(existingWaliClass ? { waliClassName: existingWaliClass } : {}),
          subjectIds: isPersonalAdmin ? store.subjects.map((s) => s.id) : ([] as string[]),
        };
        res.json({ token: signToken(userSession), user: userSession });
        return;
      }

      res.status(401).json({
        error: 'Username atau password salah, atau akun belum diaktifkan.',
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/google', async (req: Request, res: Response) => {
    if (!firebaseProjectId) {
      res.status(400).json({ error: 'Login Google tidak tersedia.' });
      return;
    }
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
    if (!idToken) {
      res.status(400).json({ error: 'Token Google tidak valid.' });
      return;
    }

    try {
      const decoded = await verifyFirebaseIdToken(idToken);
      const email = (decoded?.email ?? '').trim().toLowerCase();
      if (!(await isVerifiedFirebaseAdmin(idToken, decoded))) {
        res.status(403).json({
          error: `Email ${email || 'ini'} bukan akun Admin. Guru mapel silakan masuk menggunakan Username & Password.`,
        });
        return;
      }

      const store = readStore();
      const userSession = {
        role: 'admin' as const,
        username: email,
        displayName: decoded?.name || 'Admin / Wali Kelas',
        subjectIds: store.subjects.map((s) => s.id),
      };
      res.json({ token: signToken(userSession), user: userSession });
    } catch {
      res.status(401).json({ error: 'Verifikasi akun Google gagal.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  // --- Teacher Workspace Endpoints ---
  app.get('/api/teacher/workspace', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser!;
    if (authUser.role !== 'admin' && authUser.role !== 'teacher') {
      res.status(403).json({ error: 'Akses ditolak. Khusus Guru Mata Pelajaran.' });
      return;
    }
    const store = readStore();
    const allowedSet = new Set(authUser.subjectIds);

    const assignedSubjects =
      authUser.role === 'admin'
        ? store.subjects
        : store.subjects.filter((s) => allowedSet.has(s.id));

    const assignedSubjectIds = new Set(assignedSubjects.map((s) => s.id));

    const scopedStudents = store.students
      .filter((st) => {
        if (authUser.role === 'admin') return true;
        return (
          st.enrolledSubjectIds.length === 0 ||
          st.enrolledSubjectIds.some((id) => assignedSubjectIds.has(id))
        );
      })
      .map((st) => {
        const scopedScores: Record<string, number[]> = {};
        for (const subId of assignedSubjectIds) {
          if (st.scores[subId]) {
            scopedScores[subId] = st.scores[subId];
          }
        }
        return {
          ...st,
          scores: scopedScores,
        };
      });

    res.json({
      school: store.school,
      subjects: assignedSubjects.map(toClientSubject),
      students: scopedStudents,
    });
  });

  app.put(
    '/api/teacher/scores/:studentId/:subjectId',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      const studentId = String(req.params.studentId);
      const subjectId = String(req.params.subjectId);

      if (authUser.role !== 'admin' && !authUser.subjectIds.includes(subjectId)) {
        res.status(403).json({ error: 'Anda tidak memiliki akses ke mata pelajaran ini.' });
        return;
      }

      const store = readStore();
      const student = store.students.find((s) => s.id === studentId);
      if (!student) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }

      const cleanScores = sanitizeScores(req.body?.scores);
      student.scores[subjectId] = cleanScores;

      const nowIso = new Date().toISOString();
      const pending = Array.isArray(store.pendingTeacherScores) ? store.pendingTeacherScores : [];
      const filtered = pending.filter(
        (p) => !(p.studentId === studentId && p.subjectId === subjectId)
      );
      filtered.push({ studentId, subjectId, scores: cleanScores, updatedAt: nowIso });
      store.pendingTeacherScores = filtered;

      writeStore(store);

      res.json({ studentId, subjectId, scores: cleanScores });
    }
  );

  app.post(
    '/api/teacher/scores/:subjectId/batch',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      const subjectId = String(req.params.subjectId);

      if (authUser.role !== 'admin' && !authUser.subjectIds.includes(subjectId)) {
        res.status(403).json({ error: 'Anda tidak memiliki akses ke mata pelajaran ini.' });
        return;
      }

      const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
      const store = readStore();
      const nowIso = new Date().toISOString();
      let pending = Array.isArray(store.pendingTeacherScores) ? store.pendingTeacherScores : [];

      for (const item of updates) {
        if (!item || typeof item.studentId !== 'string') continue;
        const student = store.students.find((s) => s.id === item.studentId);
        if (student) {
          const cleanScores = sanitizeScores(item.scores);
          student.scores[subjectId] = cleanScores;
          pending = pending.filter(
            (p) => !(p.studentId === item.studentId && p.subjectId === subjectId)
          );
          pending.push({
            studentId: item.studentId,
            subjectId,
            scores: cleanScores,
            updatedAt: nowIso,
          });
        }
      }

      store.pendingTeacherScores = pending;
      writeStore(store);
      res.json({ ok: true });
    }
  );

  // --- Wali Kelas Portal Endpoints ---
  app.get('/api/walikelas/workspace', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser!;
    if (authUser.role !== 'walikelas' && authUser.role !== 'admin') {
      res.status(403).json({ error: 'Akses ditolak. Khusus Wali Kelas.' });
      return;
    }

    const store = readStore();
    const allClasses = getAllKnownClasses(store);
    const managedClasses =
      authUser.role === 'admin' ? allClasses : (authUser.managedClasses ?? []);
    const allowedClassSet = new Set(managedClasses.map((c) => c.trim().toLowerCase()));

    const scopedStudents = store.students.filter((st) =>
      allowedClassSet.has((st.kelas || store.school.kelas || '').trim().toLowerCase())
    );

    const waliProfiles = getClientWaliKelasList(store).filter((w) =>
      allowedClassSet.has(w.className.trim().toLowerCase())
    );

    res.json({
      school: store.school,
      printOptions: store.printOptions,
      subjects: store.subjects.map(toClientSubject),
      students: scopedStudents,
      managedClasses,
      waliProfiles,
    });
  });

  app.put(
    '/api/walikelas/students/:studentId',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      if (authUser.role !== 'walikelas' && authUser.role !== 'admin') {
        res.status(403).json({ error: 'Akses ditolak. Khusus Wali Kelas.' });
        return;
      }

      const studentId = String(req.params.studentId);
      const store = readStore();
      const idx = store.students.findIndex((s) => s.id === studentId);
      if (idx === -1) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }

      const existing = store.students[idx];
      const studentClass = (existing.kelas || store.school.kelas || '').trim().toLowerCase();
      if (authUser.role === 'walikelas') {
        const allowedClassSet = new Set(
          (authUser.managedClasses ?? []).map((c) => c.trim().toLowerCase())
        );
        if (!allowedClassSet.has(studentClass)) {
          res.status(403).json({
            error: `Siswa ini berada di kelas ${existing.kelas}, bukan kelas asuhan Anda.`,
          });
          return;
        }
      }

      const body = req.body ?? {};
      const nextAttendance = {
        sakit: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.sakit) || 0))),
        izin: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.izin) || 0))),
        tanpaKeterangan: Math.max(
          0,
          Math.min(365, Math.floor(Number(body.attendance?.tanpaKeterangan) || 0))
        ),
      };
      const nextCatatan = sanitizeStr(body.catatan, 500, '');

      store.students[idx] = {
        ...existing,
        attendance: nextAttendance,
        catatan: nextCatatan,
      };

      const nowIso = new Date().toISOString();
      const pendingNotes = Array.isArray(store.pendingWaliNotes) ? store.pendingWaliNotes : [];
      const filteredNotes = pendingNotes.filter((p) => p.studentId !== studentId);
      filteredNotes.push({
        studentId,
        attendance: nextAttendance,
        catatan: nextCatatan,
        updatedAt: nowIso,
      });
      store.pendingWaliNotes = filteredNotes;

      writeStore(store);
      res.json({ student: store.students[idx] });
    }
  );

  // --- Personal Input Data Rapor Jadi Operator Endpoints ---
  app.get(
    '/api/input-rapor/workspace',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      if (authUser.role !== 'input_rapor' && authUser.role !== 'admin') {
        res.status(403).json({ error: 'Akses ditolak. Khusus akun Input Data Rapor Jadi.' });
        return;
      }
      const store = readStore();
      const operatorMeta = resolveOperatorAccountMeta(store, authUser);
      const scopedEntries =
        authUser.role === 'admin'
          ? (store.inputRaporEntries ?? [])
          : (store.inputRaporEntries ?? []).filter(
              (e) =>
                (operatorMeta && e.accountId === operatorMeta.id) ||
                e.accountUsername.toLowerCase() === authUser.username.toLowerCase()
            );
      const publicWaliProfiles = getClientWaliKelasList(store).map((w) => ({
        id: w.id,
        className: w.className,
        username: w.username,
        fullName: w.fullName,
        nip: w.nip,
      }));
      const allKnownClasses = getAllKnownClasses(store);
      res.json({
        school: { ...store.school, classes: allKnownClasses },
        printOptions: store.printOptions,
        subjects: store.subjects.map(toClientSubject),
        students: store.students,
        waliKelasAccounts: publicWaliProfiles,
        inputRaporEntries: scopedEntries,
      });
    }
  );

  app.post(
    '/api/input-rapor/students',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      if (authUser.role !== 'input_rapor' && authUser.role !== 'admin') {
        res.status(403).json({ error: 'Akses ditolak. Khusus akun Input Data Rapor Jadi.' });
        return;
      }
      const store = readStore();
      const body = req.body ?? {};
      const id = `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const nextScores: Record<string, number[]> = {};
      if (body.scores && typeof body.scores === 'object') {
        for (const [subId, arr] of Object.entries(body.scores)) {
          nextScores[subId] = sanitizeScores(arr);
        }
      }
      const nextFinalScores = sanitizeFinalScores(body.finalScores);
      const nextCompetencyNotes = sanitizeCompetencyNotes(body.competencyNotes);
      const nextKokurikuler = sanitizeStr(body.kokurikuler, 1500, '');
      const nextEkstrakurikuler = sanitizeEkstrakurikuler(body.ekstrakurikuler);
      const nextTanggapan = sanitizeStr(body.tanggapanOrangTua, 500, '');
      const operatorMeta = resolveOperatorAccountMeta(store, authUser);

      const newStudent: StudentRecord = {
        id,
        name: sanitizeStr(body.name, 120, 'SISWA').toUpperCase(),
        nis: sanitizeStr(body.nis, 30, '-'),
        nisn: sanitizeStr(body.nisn, 30, ''),
        kelas: sanitizeStr(body.kelas, 30, store.school.kelas),
        ...(sanitizeStr(body.namaSekolah, 120, '')
          ? { namaSekolah: sanitizeStr(body.namaSekolah, 120, '').toUpperCase() }
          : {}),
        ...(sanitizeStr(body.alamatSekolah, 200, '')
          ? { alamatSekolah: sanitizeStr(body.alamatSekolah, 200, '').toUpperCase() }
          : {}),
        ...(sanitizeStr(body.fase, 10, '') ? { fase: sanitizeStr(body.fase, 10, '') } : {}),
        ...(sanitizeStr(body.semester, 10, '')
          ? { semester: sanitizeStr(body.semester, 10, '') }
          : {}),
        ...(sanitizeStr(body.tahunPelajaran, 20, '')
          ? { tahunPelajaran: sanitizeStr(body.tahunPelajaran, 20, '') }
          : {}),
        enrolledSubjectIds: Array.isArray(body.enrolledSubjectIds)
          ? body.enrolledSubjectIds.map(String).slice(0, 40)
          : store.subjects.map((s) => s.id),
        scores: nextScores,
        ...(nextFinalScores && Object.keys(nextFinalScores).length > 0
          ? { finalScores: nextFinalScores }
          : {}),
        ...(nextCompetencyNotes && Object.keys(nextCompetencyNotes).length > 0
          ? { competencyNotes: nextCompetencyNotes }
          : {}),
        attendance: {
          sakit: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.sakit) || 0))),
          izin: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.izin) || 0))),
          tanpaKeterangan: Math.max(
            0,
            Math.min(365, Math.floor(Number(body.attendance?.tanpaKeterangan) || 0))
          ),
        },
        catatan: sanitizeStr(
          body.catatan,
          500,
          'Tetap semangat dalam belajar dan terus tingkatkan prestasimu!'
        ),
        ...(nextKokurikuler ? { kokurikuler: nextKokurikuler } : {}),
        ...(nextEkstrakurikuler && nextEkstrakurikuler.length > 0
          ? { ekstrakurikuler: nextEkstrakurikuler }
          : {}),
        ...(nextTanggapan ? { tanggapanOrangTua: nextTanggapan } : {}),
        ...(operatorMeta
          ? {
              lastInputByAccountId: operatorMeta.id,
              lastInputByUsername: operatorMeta.username,
            }
          : {}),
      };

      store.students.push(newStudent);
      const clsSet = new Set<string>(store.school.classes ?? [store.school.kelas]);
      if (newStudent.kelas) clsSet.add(newStudent.kelas);
      store.school.classes = Array.from(clsSet).sort((a, b) => a.localeCompare(b));

      const nowIso = new Date().toISOString();
      if (operatorMeta) {
        ensurePersonalAccountInStore(store, operatorMeta);
        upsertServerInputRaporEntry(store, operatorMeta, newStudent, 'manual', nowIso);
      }

      const pending = Array.isArray(store.pendingInputRaporStudents)
        ? store.pendingInputRaporStudents.filter((p) => p.student.id !== newStudent.id)
        : [];
      pending.push({
        student: newStudent,
        ...(operatorMeta
          ? {
              accountId: operatorMeta.id,
              username: operatorMeta.username,
              displayName: operatorMeta.fullName,
            }
          : {}),
        updatedAt: nowIso,
      });
      store.pendingInputRaporStudents = pending;

      writeStore(store);
      let sheetSynced = false;
      let sheetError: string | undefined;
      if (store.appsScriptConfig?.webAppUrl) {
        const latestEntries = (store.inputRaporEntries ?? []).filter(
          (e) => e.studentId === newStudent.id && (!operatorMeta || e.accountId === operatorMeta.id)
        );
        const relayRes = await relayPersonalDataToAppsScript({
          accountMeta: operatorMeta,
          students: [newStudent],
          entries: latestEntries,
        });
        sheetSynced = relayRes.synced;
        sheetError = relayRes.error;
      }
      res.json({
        student: newStudent,
        sheetSynced,
        ...(sheetError ? { sheetError } : {}),
      });
    }
  );

  app.put(
    '/api/input-rapor/students/:studentId',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      if (authUser.role !== 'input_rapor' && authUser.role !== 'admin') {
        res.status(403).json({ error: 'Akses ditolak. Khusus akun Input Data Rapor Jadi.' });
        return;
      }
      const studentId = String(req.params.studentId);
      const store = readStore();
      const idx = store.students.findIndex((s) => s.id === studentId);
      if (idx === -1) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }

      const body = req.body ?? {};
      const existing = store.students[idx];
      const nextScores: Record<string, number[]> = { ...existing.scores };
      if (body.scores && typeof body.scores === 'object') {
        for (const [subId, arr] of Object.entries(body.scores)) {
          nextScores[subId] = sanitizeScores(arr);
        }
      }
      const nextKelas = sanitizeStr(body.kelas, 30, existing.kelas);
      const nextSchoolName =
        body.namaSekolah !== undefined
          ? sanitizeStr(body.namaSekolah, 120, '')
          : existing.namaSekolah;
      const nextAddress =
        body.alamatSekolah !== undefined
          ? sanitizeStr(body.alamatSekolah, 200, '')
          : existing.alamatSekolah;
      const nextFase =
        body.fase !== undefined ? sanitizeStr(body.fase, 10, '') : existing.fase;
      const nextSemester =
        body.semester !== undefined ? sanitizeStr(body.semester, 10, '') : existing.semester;
      const nextTahun =
        body.tahunPelajaran !== undefined
          ? sanitizeStr(body.tahunPelajaran, 20, '')
          : existing.tahunPelajaran;
      const nextFinalScores =
        body.finalScores !== undefined ? sanitizeFinalScores(body.finalScores) : existing.finalScores;
      const nextCompetencyNotes =
        body.competencyNotes !== undefined
          ? sanitizeCompetencyNotes(body.competencyNotes)
          : existing.competencyNotes;
      const nextKokurikuler =
        body.kokurikuler !== undefined
          ? sanitizeStr(body.kokurikuler, 1500, '')
          : existing.kokurikuler;
      const nextEkstrakurikuler =
        body.ekstrakurikuler !== undefined
          ? sanitizeEkstrakurikuler(body.ekstrakurikuler)
          : existing.ekstrakurikuler;
      const nextTanggapan =
        body.tanggapanOrangTua !== undefined
          ? sanitizeStr(body.tanggapanOrangTua, 500, '')
          : existing.tanggapanOrangTua;
      const operatorMeta = resolveOperatorAccountMeta(store, authUser);

      const lockIdentity = authUser.role === 'input_rapor';

      const updatedStudent: StudentRecord = {
        ...existing,
        name: lockIdentity
          ? existing.name
          : sanitizeStr(body.name, 120, existing.name).toUpperCase(),
        nis: lockIdentity ? existing.nis : sanitizeStr(body.nis, 30, existing.nis),
        nisn: lockIdentity ? (existing.nisn ?? '') : sanitizeStr(body.nisn, 30, ''),
        kelas: nextKelas,
        ...(nextSchoolName ? { namaSekolah: nextSchoolName.toUpperCase() } : {}),
        ...(nextAddress ? { alamatSekolah: nextAddress.toUpperCase() } : {}),
        ...(nextFase ? { fase: nextFase } : {}),
        ...(nextSemester ? { semester: nextSemester } : {}),
        ...(nextTahun ? { tahunPelajaran: nextTahun } : {}),
        enrolledSubjectIds: Array.isArray(body.enrolledSubjectIds)
          ? body.enrolledSubjectIds.map(String).slice(0, 40)
          : existing.enrolledSubjectIds,
        scores: nextScores,
        ...(nextFinalScores && Object.keys(nextFinalScores).length > 0
          ? { finalScores: nextFinalScores }
          : { finalScores: undefined }),
        ...(nextCompetencyNotes && Object.keys(nextCompetencyNotes).length > 0
          ? { competencyNotes: nextCompetencyNotes }
          : { competencyNotes: undefined }),
        attendance: {
          sakit: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.sakit) || 0))),
          izin: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.izin) || 0))),
          tanpaKeterangan: Math.max(
            0,
            Math.min(365, Math.floor(Number(body.attendance?.tanpaKeterangan) || 0))
          ),
        },
        catatan: sanitizeStr(body.catatan, 500, ''),
        ...(nextKokurikuler ? { kokurikuler: nextKokurikuler } : { kokurikuler: undefined }),
        ...(nextEkstrakurikuler && nextEkstrakurikuler.length > 0
          ? { ekstrakurikuler: nextEkstrakurikuler }
          : { ekstrakurikuler: undefined }),
        ...(nextTanggapan ? { tanggapanOrangTua: nextTanggapan } : { tanggapanOrangTua: undefined }),
        ...(operatorMeta
          ? {
              lastInputByAccountId: operatorMeta.id,
              lastInputByUsername: operatorMeta.username,
            }
          : {}),
      };

      store.students[idx] = updatedStudent;
      if (nextKelas) {
        const clsSet = new Set<string>(store.school.classes ?? [store.school.kelas]);
        clsSet.add(nextKelas);
        store.school.classes = Array.from(clsSet).sort((a, b) => a.localeCompare(b));
      }

      const nowIso = new Date().toISOString();
      if (operatorMeta) {
        ensurePersonalAccountInStore(store, operatorMeta);
        upsertServerInputRaporEntry(store, operatorMeta, updatedStudent, 'manual', nowIso);
      }

      const pending = Array.isArray(store.pendingInputRaporStudents)
        ? store.pendingInputRaporStudents.filter((p) => p.student.id !== updatedStudent.id)
        : [];
      pending.push({
        student: updatedStudent,
        ...(operatorMeta
          ? {
              accountId: operatorMeta.id,
              username: operatorMeta.username,
              displayName: operatorMeta.fullName,
            }
          : {}),
        updatedAt: nowIso,
      });
      store.pendingInputRaporStudents = pending;

      writeStore(store);
      let sheetSynced = false;
      let sheetError: string | undefined;
      if (store.appsScriptConfig?.webAppUrl) {
        const latestEntries = (store.inputRaporEntries ?? []).filter(
          (e) =>
            e.studentId === updatedStudent.id && (!operatorMeta || e.accountId === operatorMeta.id)
        );
        const relayRes = await relayPersonalDataToAppsScript({
          accountMeta: operatorMeta,
          students: [updatedStudent],
          entries: latestEntries,
        });
        sheetSynced = relayRes.synced;
        sheetError = relayRes.error;
      }
      res.json({
        student: updatedStudent,
        sheetSynced,
        ...(sheetError ? { sheetError } : {}),
      });
    }
  );

  app.post(
    '/api/input-rapor/sync',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser!;
      if (authUser.role !== 'input_rapor' && authUser.role !== 'admin') {
        res.status(403).json({ error: 'Akses ditolak. Khusus akun Input Data Rapor Jadi.' });
        return;
      }

      const store = readStore();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawStudents = Array.isArray(body.students) ? body.students.slice(0, 300) : [];
      const rawEntries = Array.isArray(body.inputRaporEntries)
        ? body.inputRaporEntries.slice(0, 300)
        : [];
      const rawClasses = Array.isArray(body.schoolClasses) ? body.schoolClasses.slice(0, 60) : [];
      const nowIso = new Date().toISOString();

      const operatorMeta =
        resolveOperatorAccountMeta(store, authUser) ?? {
          id: authUser.accountId || `irap_${authUser.username}`,
          username: authUser.username,
          fullName: authUser.displayName || authUser.username,
        };

      // Ensure personal account exists in store.inputRaporAccounts for Admin reconciliation
      if (authUser.role === 'input_rapor') {
        if (!Array.isArray(store.inputRaporAccounts)) store.inputRaporAccounts = [];
        const hasAcc = store.inputRaporAccounts.some(
          (a) =>
            a.id === operatorMeta.id ||
            a.username.toLowerCase() === operatorMeta.username.toLowerCase()
        );
        if (!hasAcc) {
          store.inputRaporAccounts.push({
            id: operatorMeta.id,
            username: operatorMeta.username,
            email: '',
            passwordHash: '',
            fullName: sanitizeStr(operatorMeta.fullName, 100, operatorMeta.username),
            note: 'Sinkron otomatis dari akun personal',
            active: true,
          });
        }
      }

      const findExistingStudentIndex = (candidate: {
        id?: string;
        nisn?: string;
        nis?: string;
        name?: string;
        kelas?: string;
      }): number => {
        if (candidate.id) {
          const byId = store.students.findIndex((s) => s.id === candidate.id);
          if (byId !== -1) return byId;
        }
        const nisn = (candidate.nisn ?? '').trim();
        if (nisn && nisn !== '-') {
          const byNisn = store.students.findIndex((s) => (s.nisn ?? '').trim() === nisn);
          if (byNisn !== -1) return byNisn;
        }
        const normName = (candidate.name ?? '').trim().toUpperCase();
        const normKelas = (candidate.kelas ?? '').trim().toLowerCase();
        const nis = (candidate.nis ?? '').trim();
        if (nis && nis !== '-' && normName) {
          const byNisName = store.students.findIndex(
            (s) =>
              (s.nis ?? '').trim() === nis &&
              (s.name ?? '').trim().toUpperCase() === normName &&
              (!normKelas || (s.kelas ?? '').trim().toLowerCase() === normKelas)
          );
          if (byNisName !== -1) return byNisName;
        }
        if (normName && normKelas) {
          const byNameKelas = store.students.findIndex(
            (s) =>
              (s.name ?? '').trim().toUpperCase() === normName &&
              (s.kelas ?? '').trim().toLowerCase() === normKelas
          );
          if (byNameKelas !== -1) return byNameKelas;
        }
        return -1;
      };

      const pendingMap = new Map<string, PendingInputRaporStudentSync>();
      for (const item of store.pendingInputRaporStudents ?? []) {
        pendingMap.set(item.student.id, item);
      }

      const clsSet = new Set<string>(store.school.classes ?? [store.school.kelas]);
      for (const c of rawClasses) {
        const cleaned = sanitizeStr(c, 30, '');
        if (cleaned) clsSet.add(cleaned);
      }

      const defaultSubjectIds = store.subjects.map((s) => s.id);
      const syncedStudentIds = new Set<string>();
      const remappedIds = new Map<string, string>();
      let syncedEntries = 0;

      const upsertMergedStudent = (rawStu: Record<string, unknown>, entryUpdatedAt?: string) => {
        const rawId = sanitizeStr(rawStu.id, 128, '');
        const cleanName = sanitizeStr(rawStu.name, 120, '').toUpperCase();
        if (!cleanName) return;
        const cleanNis = sanitizeStr(rawStu.nis, 30, '-');
        const cleanNisn = sanitizeStr(rawStu.nisn, 30, '');
        const cleanKelas = sanitizeStr(rawStu.kelas, 30, store.school.kelas);
        if (cleanKelas) clsSet.add(cleanKelas);

        const existingIdx = findExistingStudentIndex({
          id: rawId,
          nisn: cleanNisn,
          nis: cleanNis,
          name: cleanName,
          kelas: cleanKelas,
        });
        const existing = existingIdx >= 0 ? store.students[existingIdx] : undefined;
        const targetId = existing?.id || rawId || `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        if (rawId && rawId !== targetId) {
          remappedIds.set(rawId, targetId);
        }

        const nextScores: Record<string, number[]> = { ...(existing?.scores ?? {}) };
        if (rawStu.scores && typeof rawStu.scores === 'object') {
          for (const [subId, arr] of Object.entries(rawStu.scores as Record<string, unknown>)) {
            const cleanArr = sanitizeScores(arr);
            if (cleanArr.length > 0) nextScores[subId] = cleanArr;
          }
        }
        const incomingFinal = sanitizeFinalScores(rawStu.finalScores);
        const nextFinalScores = {
          ...(existing?.finalScores ?? {}),
          ...(incomingFinal ?? {}),
        };
        const incomingNotes = sanitizeCompetencyNotes(rawStu.competencyNotes);
        const nextCompetencyNotes = {
          ...(existing?.competencyNotes ?? {}),
          ...(incomingNotes ?? {}),
        };
        const incomingEnrolled = Array.isArray(rawStu.enrolledSubjectIds)
          ? rawStu.enrolledSubjectIds.map((v) => sanitizeStr(v, 128, '')).filter(Boolean).slice(0, 40)
          : [];
        const enrolledMerged = Array.from(
          new Set([
            ...(existing?.enrolledSubjectIds ?? []),
            ...incomingEnrolled,
            ...Object.keys(nextFinalScores),
            ...Object.keys(nextCompetencyNotes),
          ])
        ).slice(0, 40);
        const att = (rawStu.attendance && typeof rawStu.attendance === 'object'
          ? rawStu.attendance
          : {}) as Record<string, unknown>;
        const incSakit = Math.max(0, Math.min(365, Math.floor(Number(att.sakit) || 0)));
        const incIzin = Math.max(0, Math.min(365, Math.floor(Number(att.izin) || 0)));
        const incAlpa = Math.max(0, Math.min(365, Math.floor(Number(att.tanpaKeterangan) || 0)));
        const hasIncAtt = incSakit > 0 || incIzin > 0 || incAlpa > 0;
        const nextAttendance = hasIncAtt
          ? { sakit: incSakit, izin: incIzin, tanpaKeterangan: incAlpa }
          : existing?.attendance ?? { sakit: 0, izin: 0, tanpaKeterangan: 0 };

        const incCatatan = sanitizeStr(rawStu.catatan, 500, '');
        const incKokurikuler = sanitizeStr(rawStu.kokurikuler, 1500, '');
        const incEkskul = sanitizeEkstrakurikuler(rawStu.ekstrakurikuler);
        const incTanggapan = sanitizeStr(rawStu.tanggapanOrangTua, 500, '');
        const incSchoolName = sanitizeStr(rawStu.namaSekolah, 120, '');
        const incAddress = sanitizeStr(rawStu.alamatSekolah, 200, '');
        const incFase = sanitizeStr(rawStu.fase, 10, '');
        const incSemester = sanitizeStr(rawStu.semester, 10, '');
        const incTahun = sanitizeStr(rawStu.tahunPelajaran, 20, '');

        const mergedStudent: StudentRecord = {
          id: targetId,
          name: cleanName,
          nis: cleanNis !== '-' ? cleanNis : existing?.nis || '-',
          nisn: cleanNisn || existing?.nisn || '',
          kelas: cleanKelas || existing?.kelas || store.school.kelas,
          ...((incSchoolName || existing?.namaSekolah)
            ? { namaSekolah: (incSchoolName || existing?.namaSekolah || '').toUpperCase() }
            : {}),
          ...((incAddress || existing?.alamatSekolah)
            ? { alamatSekolah: (incAddress || existing?.alamatSekolah || '').toUpperCase() }
            : {}),
          ...((incFase || existing?.fase) ? { fase: incFase || existing?.fase } : {}),
          ...((incSemester || existing?.semester)
            ? { semester: incSemester || existing?.semester }
            : {}),
          ...((incTahun || existing?.tahunPelajaran)
            ? { tahunPelajaran: incTahun || existing?.tahunPelajaran }
            : {}),
          enrolledSubjectIds: enrolledMerged.length > 0 ? enrolledMerged : defaultSubjectIds,
          scores: nextScores,
          ...(Object.keys(nextFinalScores).length > 0 ? { finalScores: nextFinalScores } : {}),
          ...(Object.keys(nextCompetencyNotes).length > 0
            ? { competencyNotes: nextCompetencyNotes }
            : {}),
          attendance: nextAttendance,
          catatan: incCatatan || existing?.catatan || '',
          ...((incKokurikuler || existing?.kokurikuler)
            ? { kokurikuler: incKokurikuler || existing?.kokurikuler }
            : {}),
          ...(incEkskul.length > 0
            ? { ekstrakurikuler: incEkskul }
            : existing?.ekstrakurikuler?.length
              ? { ekstrakurikuler: existing.ekstrakurikuler }
              : {}),
          ...((incTanggapan || existing?.tanggapanOrangTua)
            ? { tanggapanOrangTua: incTanggapan || existing?.tanggapanOrangTua }
            : {}),
          lastInputByAccountId: operatorMeta.id,
          lastInputByUsername: operatorMeta.username,
        };

        if (existingIdx >= 0) {
          store.students[existingIdx] = mergedStudent;
        } else {
          store.students.push(mergedStudent);
        }

        const ts = entryUpdatedAt && !Number.isNaN(Date.parse(entryUpdatedAt))
          ? new Date(entryUpdatedAt).toISOString()
          : nowIso;
        upsertServerInputRaporEntry(store, operatorMeta, mergedStudent, 'sync', ts);
        pendingMap.set(mergedStudent.id, {
          student: mergedStudent,
          accountId: operatorMeta.id,
          username: operatorMeta.username,
          displayName: operatorMeta.fullName,
          updatedAt: ts,
        });
        syncedStudentIds.add(mergedStudent.id);
        syncedEntries += 1;
      };

      for (const item of rawStudents) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        upsertMergedStudent(item as Record<string, unknown>);
      }

      // Also absorb any personal rapor entries whose student wasn't included in rawStudents
      for (const item of rawEntries) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const entry = item as Record<string, unknown>;
        const origStuId = sanitizeStr(entry.studentId, 128, '');
        const mappedStuId = remappedIds.get(origStuId) || origStuId;
        const studentName = sanitizeStr(entry.studentName, 120, '').toUpperCase();
        if (!studentName) continue;
        const subEntries = sanitizeSubjectEntriesList(entry.subjectEntries);
        const finalScores: Record<string, number> = {};
        const competencyNotes: Record<string, string> = {};
        for (const se of subEntries) {
          if (typeof se.finalScore === 'number' && Number.isFinite(se.finalScore)) {
            finalScores[se.subjectId] = se.finalScore;
          }
          if (se.competencyNote) competencyNotes[se.subjectId] = se.competencyNote;
        }
        const entryUpdatedAt = sanitizeStr(entry.updatedAt, 64, nowIso);
        if (mappedStuId && syncedStudentIds.has(mappedStuId)) {
          // Ensure any extra subject entries merge into the already-synced student
          const idx = store.students.findIndex((s) => s.id === mappedStuId);
          if (idx >= 0) {
            const st = store.students[idx];
            const nextFinal = { ...(st.finalScores ?? {}), ...finalScores };
            const nextNotes = { ...(st.competencyNotes ?? {}), ...competencyNotes };
            const nextStu: StudentRecord = {
              ...st,
              ...(Object.keys(nextFinal).length > 0 ? { finalScores: nextFinal } : {}),
              ...(Object.keys(nextNotes).length > 0 ? { competencyNotes: nextNotes } : {}),
            };
            store.students[idx] = nextStu;
            upsertServerInputRaporEntry(store, operatorMeta, nextStu, 'sync', entryUpdatedAt);
            pendingMap.set(nextStu.id, {
              student: nextStu,
              accountId: operatorMeta.id,
              username: operatorMeta.username,
              displayName: operatorMeta.fullName,
              updatedAt: entryUpdatedAt,
            });
          }
          continue;
        }
        upsertMergedStudent(
          {
            id: mappedStuId,
            name: studentName,
            nis: entry.nis,
            nisn: entry.nisn,
            kelas: entry.kelas,
            semester: entry.semester,
            tahunPelajaran: entry.tahunPelajaran,
            enrolledSubjectIds: entry.enrolledSubjectIds,
            finalScores,
            competencyNotes,
            attendance: {
              sakit: entry.sakit,
              izin: entry.izin,
              tanpaKeterangan: entry.tanpaKeterangan,
            },
            catatan: entry.catatan,
            kokurikuler: entry.kokurikuler,
            ekstrakurikuler: entry.ekstrakurikuler,
            tanggapanOrangTua: entry.tanggapanOrangTua,
          },
          entryUpdatedAt
        );
      }

      store.school.classes = Array.from(clsSet).filter(Boolean).sort((a, b) => a.localeCompare(b));
      store.pendingInputRaporStudents = Array.from(pendingMap.values());
      writeStore(store);

      const scopedEntries =
        authUser.role === 'admin'
          ? (store.inputRaporEntries ?? [])
          : (store.inputRaporEntries ?? []).filter(
              (e) =>
                e.accountId === operatorMeta.id ||
                e.accountUsername.toLowerCase() === authUser.username.toLowerCase()
            );
      const publicWaliProfiles = getClientWaliKelasList(store).map((w) => ({
        id: w.id,
        className: w.className,
        username: w.username,
        fullName: w.fullName,
        nip: w.nip,
      }));
      let sheetSynced = false;
      let sheetError: string | undefined;
      if (store.appsScriptConfig?.webAppUrl) {
        const syncedStudentsList = Array.from(syncedStudentIds)
          .map((sid) => store.students.find((s) => s.id === sid))
          .filter((s): s is StudentRecord => Boolean(s));
        const relayRes = await relayPersonalDataToAppsScript({
          accountMeta: operatorMeta,
          students: syncedStudentsList,
          entries: scopedEntries,
        });
        sheetSynced = relayRes.synced;
        sheetError = relayRes.error;
      }

      res.json({
        syncedStudents: syncedStudentIds.size,
        syncedEntries,
        sheetSynced,
        ...(sheetError ? { sheetError } : {}),
        school: { ...store.school, classes: getAllKnownClasses(store) },
        printOptions: store.printOptions,
        subjects: store.subjects.map(toClientSubject),
        students: store.students,
        waliKelasAccounts: publicWaliProfiles,
        inputRaporEntries: scopedEntries,
      });
    }
  );

  function synthesizeStudentFromInputRaporEntry(
    entry: InputRaporEntryRecord,
    defaultKelas: string
  ): StudentRecord {
    const finalScores: Record<string, number> = {};
    const competencyNotes: Record<string, string> = {};
    for (const sub of entry.subjectEntries ?? []) {
      if (typeof sub.finalScore === 'number' && Number.isFinite(sub.finalScore)) {
        finalScores[sub.subjectId] = sub.finalScore;
      }
      if (sub.competencyNote) {
        competencyNotes[sub.subjectId] = sub.competencyNote;
      }
    }
    return {
      id: entry.studentId,
      name: (entry.studentName || 'SISWA').toUpperCase(),
      nis: entry.nis || '-',
      nisn: entry.nisn || '',
      kelas: entry.kelas || defaultKelas,
      ...(entry.semester ? { semester: entry.semester } : {}),
      ...(entry.tahunPelajaran ? { tahunPelajaran: entry.tahunPelajaran } : {}),
      enrolledSubjectIds:
        entry.enrolledSubjectIds && entry.enrolledSubjectIds.length > 0
          ? entry.enrolledSubjectIds
          : Object.keys({ ...finalScores, ...competencyNotes }),
      scores: {},
      ...(Object.keys(finalScores).length > 0 ? { finalScores } : {}),
      ...(Object.keys(competencyNotes).length > 0 ? { competencyNotes } : {}),
      attendance: {
        sakit: Math.max(0, Number(entry.sakit) || 0),
        izin: Math.max(0, Number(entry.izin) || 0),
        tanpaKeterangan: Math.max(0, Number(entry.tanpaKeterangan) || 0),
      },
      catatan: entry.catatan || '',
      ...(entry.kokurikuler ? { kokurikuler: entry.kokurikuler } : {}),
      ...(entry.ekstrakurikuler && entry.ekstrakurikuler.length > 0
        ? { ekstrakurikuler: entry.ekstrakurikuler }
        : {}),
      ...(entry.tanggapanOrangTua ? { tanggapanOrangTua: entry.tanggapanOrangTua } : {}),
      lastInputByAccountId: entry.accountId,
      lastInputByUsername: entry.accountUsername,
    };
  }

  // --- Admin Endpoints ---
  app.get(
    '/api/admin/bootstrap',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      let dirty = false;
      const studentById = new Map(store.students.map((s) => [s.id, s]));
      const latestEntryByStudentId = new Map<string, InputRaporEntryRecord>();
      for (const entry of store.inputRaporEntries ?? []) {
        if (!entry.studentId) continue;
        const prev = latestEntryByStudentId.get(entry.studentId);
        if (!prev || (entry.updatedAt ?? '') >= (prev.updatedAt ?? '')) {
          latestEntryByStudentId.set(entry.studentId, entry);
        }
      }

      for (const entry of latestEntryByStudentId.values()) {
        const existing = studentById.get(entry.studentId);
        if (!existing) {
          const created = synthesizeStudentFromInputRaporEntry(entry, store.school.kelas);
          store.students.push(created);
          studentById.set(created.id, created);
          dirty = true;
          continue;
        }
        // Non-destructively pull any missing fields from personal account raporEntry into master student
        let nextFinal = existing.finalScores ? { ...existing.finalScores } : undefined;
        let nextNotes = existing.competencyNotes ? { ...existing.competencyNotes } : undefined;
        let changed = false;
        for (const sub of entry.subjectEntries ?? []) {
          if (
            typeof sub.finalScore === 'number' &&
            Number.isFinite(sub.finalScore) &&
            nextFinal?.[sub.subjectId] === undefined
          ) {
            if (!nextFinal) nextFinal = {};
            nextFinal[sub.subjectId] = sub.finalScore;
            changed = true;
          }
          if (sub.competencyNote && !nextNotes?.[sub.subjectId]) {
            if (!nextNotes) nextNotes = {};
            nextNotes[sub.subjectId] = sub.competencyNote;
            changed = true;
          }
        }
        const stuAttZero =
          (existing.attendance?.sakit ?? 0) === 0 &&
          (existing.attendance?.izin ?? 0) === 0 &&
          (existing.attendance?.tanpaKeterangan ?? 0) === 0;
        const entryHasAtt = entry.sakit > 0 || entry.izin > 0 || entry.tanpaKeterangan > 0;
        if (stuAttZero && entryHasAtt) {
          existing.attendance = {
            sakit: Math.max(0, Number(entry.sakit) || 0),
            izin: Math.max(0, Number(entry.izin) || 0),
            tanpaKeterangan: Math.max(0, Number(entry.tanpaKeterangan) || 0),
          };
          changed = true;
        }
        if (!existing.catatan?.trim() && entry.catatan?.trim()) {
          existing.catatan = entry.catatan;
          changed = true;
        }
        if (!existing.kokurikuler?.trim() && entry.kokurikuler?.trim()) {
          existing.kokurikuler = entry.kokurikuler;
          changed = true;
        }
        if (
          (!existing.ekstrakurikuler || existing.ekstrakurikuler.length === 0) &&
          entry.ekstrakurikuler &&
          entry.ekstrakurikuler.length > 0
        ) {
          existing.ekstrakurikuler = entry.ekstrakurikuler;
          changed = true;
        }
        if (!existing.tanggapanOrangTua?.trim() && entry.tanggapanOrangTua?.trim()) {
          existing.tanggapanOrangTua = entry.tanggapanOrangTua;
          changed = true;
        }
        if (!existing.semester && entry.semester) {
          existing.semester = entry.semester;
          changed = true;
        }
        if (!existing.tahunPelajaran && entry.tahunPelajaran) {
          existing.tahunPelajaran = entry.tahunPelajaran;
          changed = true;
        }
        if (existing.enrolledSubjectIds.length === 0 && entry.enrolledSubjectIds?.length) {
          existing.enrolledSubjectIds = entry.enrolledSubjectIds;
          changed = true;
        }
        if (!existing.lastInputByAccountId && entry.accountId) {
          existing.lastInputByAccountId = entry.accountId;
          changed = true;
        }
        if (!existing.lastInputByUsername && entry.accountUsername) {
          existing.lastInputByUsername = entry.accountUsername;
          changed = true;
        }
        if (changed) {
          if (nextFinal) existing.finalScores = nextFinal;
          if (nextNotes) existing.competencyNotes = nextNotes;
          dirty = true;
        }
      }

      const existingClasses = store.school.classes ?? [];
      const nextClasses = getAllKnownClasses(store);
      const existingLower = new Set(existingClasses.map((c) => c.trim().toLowerCase()));
      if (
        nextClasses.length !== existingClasses.length ||
        nextClasses.some((c) => !existingLower.has(c.toLowerCase()))
      ) {
        store.school.classes = nextClasses;
        dirty = true;
      }
      if (dirty) {
        writeStore(store);
      }

      res.json({
        school: store.school,
        printOptions: store.printOptions,
        subjects: store.subjects.map(toClientSubject),
        students: store.students,
        waliKelasAccounts: getClientWaliKelasList(store),
        inputRaporAccounts: getClientInputRaporList(store),
        inputRaporEntries: store.inputRaporEntries ?? [],
      });
    }
  );

  app.post(
    '/api/admin/logo',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const dataUrl = typeof req.body?.pngDataUrl === 'string' ? req.body.pngDataUrl.trim() : '';
      const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        res.status(400).json({ error: 'Format gambar logo tidak valid (harus PNG).' });
        return;
      }
      const buf = Buffer.from(match[1], 'base64');
      // Verify PNG magic signature and cap size at 512 KB
      const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (buf.length < 24 || buf.length > 512 * 1024 || !buf.subarray(0, 8).equals(pngMagic)) {
        res.status(400).json({ error: 'File logo PNG tidak valid atau terlalu besar (maks 512 KB).' });
        return;
      }
      fs.writeFileSync(LOGO_FILE_PATH, buf);
      const logoUrl = `/api/brand/logo?v=${Date.now()}`;
      const store = readStore();
      store.school = {
        ...store.school,
        appLogoUrl: logoUrl,
      };
      writeStore(store);
      res.json({ logoUrl });
    }
  );

  app.delete(
    '/api/admin/logo',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      try {
        if (fs.existsSync(LOGO_FILE_PATH)) {
          fs.unlinkSync(LOGO_FILE_PATH);
        }
      } catch {
        // Ignore cleanup failure
      }
      const store = readStore();
      store.school = {
        ...store.school,
        appLogoUrl: '',
      };
      writeStore(store);
      res.json({ ok: true });
    }
  );

  app.put(
    '/api/admin/school',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      const s = req.body?.school;
      const p = req.body?.printOptions;

      if (s && typeof s === 'object') {
        store.school = {
          appName: sanitizeStr(s.appName, 60, store.school.appName || 'RaporSAS'),
          appLogoUrl:
            s.appLogoUrl !== undefined
              ? sanitizeLogoUrl(s.appLogoUrl)
              : sanitizeLogoUrl(store.school.appLogoUrl),
          appLogoPreset:
            s.appLogoPreset !== undefined
              ? sanitizeLogoPreset(s.appLogoPreset)
              : sanitizeLogoPreset(store.school.appLogoPreset),
          appLogoColor:
            s.appLogoColor !== undefined
              ? sanitizeLogoColor(s.appLogoColor)
              : sanitizeLogoColor(store.school.appLogoColor),
          namaSekolah: sanitizeStr(s.namaSekolah, 120, store.school.namaSekolah),
          alamatSekolah: sanitizeStr(s.alamatSekolah, 200, store.school.alamatSekolah),
          kelas: sanitizeStr(s.kelas, 30, store.school.kelas),
          fase: sanitizeStr(s.fase, 10, store.school.fase),
          semester: sanitizeStr(s.semester, 10, store.school.semester),
          tahunPelajaran: sanitizeStr(s.tahunPelajaran, 20, store.school.tahunPelajaran),
          kotaTanggal: sanitizeStr(s.kotaTanggal, 80, store.school.kotaTanggal),
          waliKelasNama: sanitizeStr(s.waliKelasNama, 100, store.school.waliKelasNama),
          waliKelasNip: sanitizeStr(s.waliKelasNip, 40, ''),
          kepalaSekolahNama: sanitizeStr(s.kepalaSekolahNama, 100, store.school.kepalaSekolahNama),
          kepalaSekolahNip: sanitizeStr(s.kepalaSekolahNip, 40, ''),
          kkmDefault: Math.max(0, Math.min(100, Number(s.kkmDefault) || 0)),
          classes: Array.isArray(s.classes)
            ? Array.from(
                new Set<string>(
                  (s.classes as unknown[])
                    .map((c) => sanitizeStr(c, 30, ''))
                    .filter((c): c is string => Boolean(c))
                )
              ).slice(0, 60)
            : store.school.classes,
        };
      }

      if (p && typeof p === 'object') {
        store.printOptions = {
          showOverallAverageRow: Boolean(p.showOverallAverageRow),
          showQrSignatures: Boolean(p.showQrSignatures),
          showParentSignLine: Boolean(p.showParentSignLine),
          paperSize: p.paperSize === 'F4' ? 'F4' : 'A4',
          reportFormat: p.reportFormat === 'rapor_akhir' ? 'rapor_akhir' : 'sumatif',
          fontSize: sanitizeFontSize(p.fontSize ?? store.printOptions.fontSize),
        };
      }

      writeStore(store);
      res.json({ school: store.school, printOptions: store.printOptions });
    }
  );

  app.post(
    '/api/admin/students',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      const body = req.body ?? {};
      const id = `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const nextScores: Record<string, number[]> = {};
      if (body.scores && typeof body.scores === 'object') {
        for (const [subId, arr] of Object.entries(body.scores)) {
          nextScores[subId] = sanitizeScores(arr);
        }
      }
      const nextFinalScores = sanitizeFinalScores(body.finalScores);
      const nextCompetencyNotes = sanitizeCompetencyNotes(body.competencyNotes);
      const nextKokurikuler = sanitizeStr(body.kokurikuler, 1500, '');
      const nextEkstrakurikuler = sanitizeEkstrakurikuler(body.ekstrakurikuler);
      const nextTanggapan = sanitizeStr(body.tanggapanOrangTua, 500, '');

      const newStudent: StudentRecord = {
        id,
        name: sanitizeStr(body.name, 120, 'SISWA').toUpperCase(),
        nis: sanitizeStr(body.nis, 30, '-'),
        nisn: sanitizeStr(body.nisn, 30, ''),
        kelas: sanitizeStr(body.kelas, 30, store.school.kelas),
        ...(sanitizeStr(body.namaSekolah, 120, '')
          ? { namaSekolah: sanitizeStr(body.namaSekolah, 120, '').toUpperCase() }
          : {}),
        ...(sanitizeStr(body.alamatSekolah, 200, '')
          ? { alamatSekolah: sanitizeStr(body.alamatSekolah, 200, '').toUpperCase() }
          : {}),
        ...(sanitizeStr(body.fase, 10, '') ? { fase: sanitizeStr(body.fase, 10, '') } : {}),
        ...(sanitizeStr(body.semester, 10, '')
          ? { semester: sanitizeStr(body.semester, 10, '') }
          : {}),
        ...(sanitizeStr(body.tahunPelajaran, 20, '')
          ? { tahunPelajaran: sanitizeStr(body.tahunPelajaran, 20, '') }
          : {}),
        enrolledSubjectIds: Array.isArray(body.enrolledSubjectIds)
          ? body.enrolledSubjectIds.map(String).slice(0, 40)
          : store.subjects.map((s) => s.id),
        scores: nextScores,
        ...(nextFinalScores && Object.keys(nextFinalScores).length > 0
          ? { finalScores: nextFinalScores }
          : {}),
        ...(nextCompetencyNotes && Object.keys(nextCompetencyNotes).length > 0
          ? { competencyNotes: nextCompetencyNotes }
          : {}),
        attendance: {
          sakit: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.sakit) || 0))),
          izin: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.izin) || 0))),
          tanpaKeterangan: Math.max(
            0,
            Math.min(365, Math.floor(Number(body.attendance?.tanpaKeterangan) || 0))
          ),
        },
        catatan: sanitizeStr(
          body.catatan,
          500,
          'Tetap semangat dalam belajar dan terus tingkatkan prestasimu!'
        ),
        ...(nextKokurikuler ? { kokurikuler: nextKokurikuler } : {}),
        ...(nextEkstrakurikuler && nextEkstrakurikuler.length > 0
          ? { ekstrakurikuler: nextEkstrakurikuler }
          : {}),
        ...(nextTanggapan ? { tanggapanOrangTua: nextTanggapan } : {}),
      };

      store.students.push(newStudent);
      const clsSet = new Set<string>(store.school.classes ?? [store.school.kelas]);
      if (newStudent.kelas) clsSet.add(newStudent.kelas);
      store.school.classes = Array.from(clsSet).sort((a, b) => a.localeCompare(b));
      writeStore(store);
      res.json({ student: newStudent });
    }
  );

  app.post(
    '/api/admin/students/import',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const incoming = Array.isArray(req.body?.students) ? req.body.students : null;
      if (!incoming || incoming.length === 0) {
        res.status(400).json({ error: 'Daftar siswa yang akan diimpor masih kosong.' });
        return;
      }
      if (incoming.length > 500) {
        res.status(400).json({ error: 'Maksimal 500 siswa dalam satu kali impor.' });
        return;
      }

      const duplicateMode: 'skip' | 'update' | 'add' =
        req.body?.duplicateMode === 'update'
          ? 'update'
          : req.body?.duplicateMode === 'add'
            ? 'add'
            : 'skip';
      const applySchoolFromFirst = Boolean(req.body?.applySchoolFromFirst);

      const store = readStore();
      const subjIds = store.subjects.map((s) => s.id);
      const classSet = new Set<string>(store.school.classes ?? [store.school.kelas]);

      let importedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let appliedSchool = false;

      incoming.forEach((raw: Record<string, unknown>, idx: number) => {
        if (!raw || typeof raw !== 'object') {
          skippedCount += 1;
          return;
        }
        const name = sanitizeStr(raw.name, 120, '').toUpperCase();
        if (!name) {
          skippedCount += 1;
          return;
        }

        const nis = sanitizeStr(raw.nis, 30, '-');
        const nisn = sanitizeStr(raw.nisn, 30, '-');
        const kelas = sanitizeStr(raw.kelas, 30, store.school.kelas) || store.school.kelas;
        const namaSekolah = sanitizeStr(raw.namaSekolah, 120, '');
        const alamatSekolah = sanitizeStr(raw.alamatSekolah, 200, '');
        const fase = sanitizeStr(raw.fase, 10, '');
        const semester = sanitizeStr(raw.semester, 10, '');
        const tahunPelajaran = sanitizeStr(raw.tahunPelajaran, 20, '');

        if (applySchoolFromFirst && !appliedSchool) {
          if (namaSekolah) store.school.namaSekolah = namaSekolah.toUpperCase();
          if (alamatSekolah) store.school.alamatSekolah = alamatSekolah.toUpperCase();
          if (kelas) store.school.kelas = kelas;
          if (fase) store.school.fase = fase;
          if (semester) store.school.semester = semester;
          if (tahunPelajaran) store.school.tahunPelajaran = tahunPelajaran;
          appliedSchool = true;
        }

        classSet.add(kelas);

        const existingIndex =
          duplicateMode === 'add'
            ? -1
            : store.students.findIndex((st) => {
                const sameNis = nis !== '-' && st.nis !== '-' && st.nis.toLowerCase() === nis.toLowerCase();
                const sameNameAndClass =
                  st.name.toLowerCase() === name.toLowerCase() &&
                  st.kelas.toLowerCase() === kelas.toLowerCase();
                return sameNis || sameNameAndClass;
              });

        if (existingIndex !== -1) {
          if (duplicateMode === 'skip') {
            skippedCount += 1;
            return;
          }
          const existing = store.students[existingIndex];
          store.students[existingIndex] = {
            ...existing,
            name,
            nis: nis !== '-' ? nis : existing.nis,
            nisn: nisn !== '-' ? nisn : existing.nisn,
            kelas,
            namaSekolah: namaSekolah || existing.namaSekolah,
            alamatSekolah: alamatSekolah || existing.alamatSekolah,
            fase: fase || existing.fase,
            semester: semester || existing.semester,
            tahunPelajaran: tahunPelajaran || existing.tahunPelajaran,
          };
          updatedCount += 1;
          return;
        }

        const newStudent: StudentRecord = {
          id: `stu_${Date.now()}_${idx}`,
          name,
          nis,
          nisn,
          kelas,
          ...(namaSekolah ? { namaSekolah: namaSekolah.toUpperCase() } : {}),
          ...(alamatSekolah ? { alamatSekolah: alamatSekolah.toUpperCase() } : {}),
          ...(fase ? { fase } : {}),
          ...(semester ? { semester } : {}),
          ...(tahunPelajaran ? { tahunPelajaran } : {}),
          enrolledSubjectIds: [...subjIds],
          scores: {},
          attendance: { sakit: 0, izin: 0, tanpaKeterangan: 0 },
          catatan: 'Tetap semangat dalam belajar dan terus tingkatkan prestasimu!',
        };
        store.students.push(newStudent);
        importedCount += 1;
      });

      store.school.classes = Array.from(classSet).filter(Boolean).sort((a, b) => a.localeCompare(b));
      writeStore(store);

      res.json({
        students: store.students,
        school: store.school,
        importedCount,
        updatedCount,
        skippedCount,
      });
    }
  );

  app.put(
    '/api/admin/students/:studentId',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const studentId = String(req.params.studentId);
      const store = readStore();
      const idx = store.students.findIndex((s) => s.id === studentId);
      if (idx === -1) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }

      const body = req.body ?? {};
      const existing = store.students[idx];
      const nextScores: Record<string, number[]> = { ...existing.scores };
      if (body.scores && typeof body.scores === 'object') {
        for (const [subId, arr] of Object.entries(body.scores)) {
          nextScores[subId] = sanitizeScores(arr);
        }
      }

      const nextKelas = sanitizeStr(body.kelas, 30, existing.kelas);
      const nextSchoolName =
        body.namaSekolah !== undefined
          ? sanitizeStr(body.namaSekolah, 120, '')
          : existing.namaSekolah;
      const nextAddress =
        body.alamatSekolah !== undefined
          ? sanitizeStr(body.alamatSekolah, 200, '')
          : existing.alamatSekolah;
      const nextFase =
        body.fase !== undefined ? sanitizeStr(body.fase, 10, '') : existing.fase;
      const nextSemester =
        body.semester !== undefined ? sanitizeStr(body.semester, 10, '') : existing.semester;
      const nextTahun =
        body.tahunPelajaran !== undefined
          ? sanitizeStr(body.tahunPelajaran, 20, '')
          : existing.tahunPelajaran;

      const nextFinalScores =
        body.finalScores !== undefined ? sanitizeFinalScores(body.finalScores) : existing.finalScores;
      const nextCompetencyNotes =
        body.competencyNotes !== undefined
          ? sanitizeCompetencyNotes(body.competencyNotes)
          : existing.competencyNotes;
      const nextKokurikuler =
        body.kokurikuler !== undefined
          ? sanitizeStr(body.kokurikuler, 1500, '')
          : existing.kokurikuler;
      const nextEkstrakurikuler =
        body.ekstrakurikuler !== undefined
          ? sanitizeEkstrakurikuler(body.ekstrakurikuler)
          : existing.ekstrakurikuler;
      const nextTanggapan =
        body.tanggapanOrangTua !== undefined
          ? sanitizeStr(body.tanggapanOrangTua, 500, '')
          : existing.tanggapanOrangTua;

      store.students[idx] = {
        ...existing,
        name: sanitizeStr(body.name, 120, existing.name).toUpperCase(),
        nis: sanitizeStr(body.nis, 30, existing.nis),
        nisn: sanitizeStr(body.nisn, 30, ''),
        kelas: nextKelas,
        ...(nextSchoolName ? { namaSekolah: nextSchoolName.toUpperCase() } : {}),
        ...(nextAddress ? { alamatSekolah: nextAddress.toUpperCase() } : {}),
        ...(nextFase ? { fase: nextFase } : {}),
        ...(nextSemester ? { semester: nextSemester } : {}),
        ...(nextTahun ? { tahunPelajaran: nextTahun } : {}),
        enrolledSubjectIds: Array.isArray(body.enrolledSubjectIds)
          ? body.enrolledSubjectIds.map(String).slice(0, 40)
          : existing.enrolledSubjectIds,
        scores: nextScores,
        ...(nextFinalScores && Object.keys(nextFinalScores).length > 0
          ? { finalScores: nextFinalScores }
          : { finalScores: undefined }),
        ...(nextCompetencyNotes && Object.keys(nextCompetencyNotes).length > 0
          ? { competencyNotes: nextCompetencyNotes }
          : { competencyNotes: undefined }),
        attendance: {
          sakit: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.sakit) || 0))),
          izin: Math.max(0, Math.min(365, Math.floor(Number(body.attendance?.izin) || 0))),
          tanpaKeterangan: Math.max(
            0,
            Math.min(365, Math.floor(Number(body.attendance?.tanpaKeterangan) || 0))
          ),
        },
        catatan: sanitizeStr(body.catatan, 500, ''),
        ...(nextKokurikuler ? { kokurikuler: nextKokurikuler } : { kokurikuler: undefined }),
        ...(nextEkstrakurikuler && nextEkstrakurikuler.length > 0
          ? { ekstrakurikuler: nextEkstrakurikuler }
          : { ekstrakurikuler: undefined }),
        ...(nextTanggapan ? { tanggapanOrangTua: nextTanggapan } : { tanggapanOrangTua: undefined }),
      };

      if (nextKelas) {
        const clsSet = new Set<string>(store.school.classes ?? [store.school.kelas]);
        clsSet.add(nextKelas);
        store.school.classes = Array.from(clsSet).sort((a, b) => a.localeCompare(b));
      }

      writeStore(store);
      res.json({ student: store.students[idx] });
    }
  );

  app.delete(
    '/api/admin/students/:studentId',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const studentId = String(req.params.studentId);
      const store = readStore();
      store.students = store.students.filter((s) => s.id !== studentId);
      if (Array.isArray(store.inputRaporEntries)) {
        store.inputRaporEntries = store.inputRaporEntries.filter(
          (e) => e.studentId !== studentId
        );
      }
      writeStore(store);
      res.json({ ok: true });
    }
  );

  app.put(
    '/api/admin/subjects',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const incomingList = Array.isArray(req.body?.subjects) ? req.body.subjects : null;
      if (!incomingList) {
        res.status(400).json({ error: 'Daftar mata pelajaran tidak valid.' });
        return;
      }

      const store = readStore();
      const prevMap = new Map(store.subjects.map((s) => [s.id, s]));

      const updatedSubjects: SubjectRecord[] = incomingList.map((item: Record<string, unknown>, idx: number) => {
        const id = sanitizeStr(item.id, 120, `mapel_${Date.now()}_${idx}`);
        const prev = prevMap.get(id);
        const suggestedUsername =
          sanitizeUsername(item.teacherUsername) ??
          prev?.teacherUsername ??
          `guru_${id.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 20) || idx + 1}`;

        return {
          id,
          name: sanitizeStr(item.name, 120, prev?.name ?? 'Mata Pelajaran'),
          group: sanitizeStr(item.group, 120, prev?.group ?? DEFAULT_GROUP),
          order: idx + 1,
          teacherUsername: suggestedUsername,
          teacherEmail: sanitizeStr(item.teacherEmail, 120, prev?.teacherEmail ?? '').toLowerCase(),
          teacherPasswordHash: prev?.teacherPasswordHash ?? '',
          teacherName: sanitizeStr(item.teacherName, 100, prev?.teacherName ?? ''),
          teacherNip: sanitizeStr(item.teacherNip, 40, prev?.teacherNip ?? ''),
        };
      });

      const nextIds = new Set(updatedSubjects.map((s) => s.id));
      for (const st of store.students) {
        const currentSet = new Set(st.enrolledSubjectIds);
        for (const s of updatedSubjects) {
          if (!prevMap.has(s.id)) currentSet.add(s.id);
        }
        st.enrolledSubjectIds = Array.from(currentSet).filter((id) => nextIds.has(id));
      }

      store.subjects = updatedSubjects;
      writeStore(store);
      res.json({ subjects: store.subjects.map(toClientSubject) });
    }
  );

  app.put(
    '/api/admin/teacher-accounts/:subjectId',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const subjectId = String(req.params.subjectId);
      const store = readStore();
      const subj = store.subjects.find((s) => s.id === subjectId);
      if (!subj) {
        res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
        return;
      }

      const username = sanitizeUsername(req.body?.teacherUsername);
      if (!username) {
        res.status(400).json({
          error: 'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).',
        });
        return;
      }

      if (
        (store.adminAccount && store.adminAccount.username === username) ||
        (store.waliKelasAccounts ?? []).some((w) => w.username.toLowerCase() === username)
      ) {
        res.status(409).json({
          error: 'Username tidak boleh sama dengan username Admin atau akun Wali Kelas.',
        });
        return;
      }

      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (newPassword && newPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }

      const sameUserSubjects = store.subjects.filter(
        (s) => s.id !== subjectId && s.teacherUsername.toLowerCase() === username
      );

      subj.teacherUsername = username;
      if (req.body?.teacherEmail !== undefined) {
        subj.teacherEmail = sanitizeStr(req.body.teacherEmail, 120, '').toLowerCase();
      }
      subj.teacherName = sanitizeStr(req.body?.teacherName, 100, subj.teacherName);
      subj.teacherNip = sanitizeStr(req.body?.teacherNip, 40, '');

      if (newPassword) {
        const hashed = hashPassword(newPassword);
        subj.teacherPasswordHash = hashed;
        for (const other of sameUserSubjects) {
          other.teacherPasswordHash = hashed;
        }
      } else if (!subj.teacherPasswordHash && sameUserSubjects[0]?.teacherPasswordHash) {
        subj.teacherPasswordHash = sameUserSubjects[0].teacherPasswordHash;
      }

      writeStore(store);
      res.json({ subjects: store.subjects.map(toClientSubject) });
    }
  );

  app.post(
    '/api/admin/teacher-accounts/bulk-provision',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const mode = req.body?.mode === 'uniform' ? 'uniform' : 'random';
      const customPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const overwriteExisting = Boolean(req.body?.overwriteExisting);

      if (mode === 'uniform' && customPassword.length < 6) {
        res.status(400).json({ error: 'Password seragam minimal 6 karakter.' });
        return;
      }

      const store = readStore();
      const incomingSubjects = Array.isArray(req.body?.subjects) ? req.body.subjects : [];
      if (incomingSubjects.length > 0) {
        const existingMap = new Map(store.subjects.map((s) => [s.id, s]));
        for (const raw of incomingSubjects) {
          if (!raw || typeof raw !== 'object') continue;
          const sid = sanitizeStr((raw as Record<string, unknown>).id, 120, '');
          if (!sid) continue;
          const prev = existingMap.get(sid);
          const nextUname =
            sanitizeUsername((raw as Record<string, unknown>).teacherUsername) ??
            prev?.teacherUsername ??
            `guru_${sid.replace(/[^a-z0-9]/gi, '').toLowerCase()}`;
          if (prev) {
            prev.teacherUsername = nextUname;
            if ((raw as Record<string, unknown>).teacherName !== undefined) {
              prev.teacherName = sanitizeStr(
                (raw as Record<string, unknown>).teacherName,
                100,
                prev.teacherName
              );
            }
            if ((raw as Record<string, unknown>).teacherNip !== undefined) {
              prev.teacherNip = sanitizeStr((raw as Record<string, unknown>).teacherNip, 40, '');
            }
            if ((raw as Record<string, unknown>).teacherEmail !== undefined) {
              prev.teacherEmail = sanitizeStr(
                (raw as Record<string, unknown>).teacherEmail,
                120,
                ''
              ).toLowerCase();
            }
          } else {
            store.subjects.push({
              id: sid,
              name: sanitizeStr((raw as Record<string, unknown>).name, 120, 'Mata Pelajaran'),
              group: sanitizeStr((raw as Record<string, unknown>).group, 120, DEFAULT_GROUP),
              order: Number((raw as Record<string, unknown>).order) || store.subjects.length + 1,
              teacherUsername: nextUname,
              teacherEmail: sanitizeStr(
                (raw as Record<string, unknown>).teacherEmail,
                120,
                ''
              ).toLowerCase(),
              teacherPasswordHash: '',
              teacherName: sanitizeStr((raw as Record<string, unknown>).teacherName, 100, ''),
              teacherNip: sanitizeStr((raw as Record<string, unknown>).teacherNip, 40, ''),
            });
          }
        }
      }

      const provisionedCredentials: Array<{
        subjectId: string;
        subjectName: string;
        teacherName: string;
        username: string;
        password: string;
      }> = [];

      const generatedByUsername = new Map<string, { plain: string; hash: string }>();

      for (const subj of store.subjects) {
        if (!overwriteExisting && subj.teacherPasswordHash) {
          continue;
        }
        const uname =
          sanitizeUsername(subj.teacherUsername) ??
          `guru_${subj.id.replace(/[^a-z0-9]/gi, '').toLowerCase()}`;
        subj.teacherUsername = uname;

        let pair = generatedByUsername.get(uname);
        if (!pair) {
          const plain = mode === 'uniform' ? customPassword : generateReadablePassword(8);
          pair = { plain, hash: hashPassword(plain) };
          generatedByUsername.set(uname, pair);
        }

        subj.teacherPasswordHash = pair.hash;
        provisionedCredentials.push({
          subjectId: subj.id,
          subjectName: subj.name,
          teacherName: subj.teacherName,
          username: uname,
          password: pair.plain,
        });
      }

      writeStore(store);
      res.json({
        subjects: store.subjects.map(toClientSubject),
        credentials: provisionedCredentials,
      });
    }
  );

  app.put(
    '/api/admin/walikelas-accounts/:className',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const targetClass = sanitizeStr(safeDecodeParam(req.params.className), 30, '');
      if (!targetClass) {
        res.status(400).json({ error: 'Nama kelas tidak valid.' });
        return;
      }

      const username = sanitizeUsername(req.body?.username);
      if (!username) {
        res.status(400).json({
          error: 'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).',
        });
        return;
      }

      const store = readStore();
      if (
        (store.adminAccount && store.adminAccount.username === username) ||
        store.subjects.some((s) => s.teacherUsername.toLowerCase() === username)
      ) {
        res.status(409).json({
          error: 'Username tidak boleh sama dengan username Admin atau akun Guru Mapel.',
        });
        return;
      }

      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (newPassword && newPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }

      if (!Array.isArray(store.waliKelasAccounts)) {
        store.waliKelasAccounts = [];
      }

      const targetTahun = normalizeWaliYear(req.body?.tahunPelajaran || store.school.tahunPelajaran);
      const yearSlug = targetTahun.replace(/[^a-z0-9]/g, '');

      let record = store.waliKelasAccounts.find(
        (w) =>
          w.className.trim().toLowerCase() === targetClass.toLowerCase() &&
          normalizeWaliYear(w.tahunPelajaran) === targetTahun
      );
      if (!record) {
        record = {
          id: `wali_${targetClass.toLowerCase().replace(/[^a-z0-9]/g, '_')}${yearSlug ? `_${yearSlug}` : ''}_${Date.now()}`,
          className: targetClass,
          ...(targetTahun ? { tahunPelajaran: targetTahun } : {}),
          username,
          passwordHash: '',
          fullName: `Wali Kelas ${targetClass}`,
          nip: '',
        };
        store.waliKelasAccounts.push(record);
      }

      const sameUserAccounts = store.waliKelasAccounts.filter(
        (w) => w.id !== record!.id && w.username.toLowerCase() === username
      );

      record.className = targetClass;
      if (targetTahun) {
        record.tahunPelajaran = targetTahun;
      }
      record.username = username;
      if (req.body?.waliEmail !== undefined) {
        record.waliEmail = sanitizeStr(req.body.waliEmail, 120, '').toLowerCase();
      }
      record.fullName = sanitizeStr(req.body?.fullName, 100, record.fullName || `Wali Kelas ${targetClass}`);
      record.nip = sanitizeStr(req.body?.nip, 40, '');

      if (newPassword) {
        const hashed = hashPassword(newPassword);
        record.passwordHash = hashed;
        for (const other of sameUserAccounts) {
          other.passwordHash = hashed;
        }
      } else if (!record.passwordHash && sameUserAccounts[0]?.passwordHash) {
        record.passwordHash = sameUserAccounts[0].passwordHash;
      }

      if (
        targetClass.toLowerCase() === (store.school.kelas || '').trim().toLowerCase() &&
        (!targetTahun || targetTahun === normalizeWaliYear(store.school.tahunPelajaran))
      ) {
        if (record.fullName) store.school.waliKelasNama = record.fullName;
        store.school.waliKelasNip = record.nip;
      }

      const clsSet = new Set<string>(store.school.classes ?? [store.school.kelas]);
      clsSet.add(targetClass);
      store.school.classes = Array.from(clsSet).filter(Boolean).sort((a, b) => a.localeCompare(b));

      writeStore(store);
      res.json({
        waliKelasAccounts: getClientWaliKelasList(store),
        school: store.school,
      });
    }
  );

  app.post(
    '/api/admin/walikelas-accounts/bulk-provision',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const mode = req.body?.mode === 'uniform' ? 'uniform' : 'random';
      const customPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const overwriteExisting = Boolean(req.body?.overwriteExisting);
      const incomingAccounts = Array.isArray(req.body?.accounts) ? req.body.accounts : [];

      if (mode === 'uniform' && customPassword.length < 6) {
        res.status(400).json({ error: 'Password seragam minimal 6 karakter.' });
        return;
      }

      const store = readStore();
      if (!Array.isArray(store.waliKelasAccounts)) {
        store.waliKelasAccounts = [];
      }

      const defaultBulkYear = normalizeWaliYear(req.body?.tahunPelajaran || store.school.tahunPelajaran);
      const incomingMap = new Map<
        string,
        {
          className: string;
          tahunPelajaran: string;
          username?: string;
          fullName?: string;
          nip?: string;
          waliEmail?: string;
        }
      >();
      const extraClasses: string[] = [];
      for (const raw of incomingAccounts) {
        if (!raw || typeof raw !== 'object') continue;
        const cls = sanitizeStr((raw as Record<string, unknown>).className, 30, '');
        if (!cls) continue;
        const yr = normalizeWaliYear((raw as Record<string, unknown>).tahunPelajaran || defaultBulkYear);
        extraClasses.push(cls);
        incomingMap.set(cls.toLowerCase(), {
          className: cls,
          tahunPelajaran: yr,
          username: sanitizeUsername((raw as Record<string, unknown>).username) ?? undefined,
          fullName: sanitizeStr((raw as Record<string, unknown>).fullName, 100, '') || undefined,
          nip: sanitizeStr((raw as Record<string, unknown>).nip, 40, ''),
          waliEmail: sanitizeStr((raw as Record<string, unknown>).waliEmail, 120, '').toLowerCase(),
        });
      }

      const knownClasses = Array.from(new Set([...getAllKnownClasses(store), ...extraClasses])).sort(
        (a, b) => a.localeCompare(b)
      );
      const credentials: Array<{
        className: string;
        fullName: string;
        username: string;
        password: string;
      }> = [];
      const generatedByUsername = new Map<string, { plain: string; hash: string }>();

      for (const cls of knownClasses) {
        const extra = incomingMap.get(cls.toLowerCase());
        const targetTahun = extra?.tahunPelajaran ?? defaultBulkYear;
        const yearSlug = targetTahun.replace(/[^a-z0-9]/g, '');
        let record = store.waliKelasAccounts.find(
          (w) =>
            w.className.trim().toLowerCase() === cls.toLowerCase() &&
            normalizeWaliYear(w.tahunPelajaran) === targetTahun
        );
        if (!record) {
          const isDefaultClass = cls.toLowerCase() === (store.school.kelas || '').trim().toLowerCase();
          record = {
            id: `wali_${cls.toLowerCase().replace(/[^a-z0-9]/g, '_')}${yearSlug ? `_${yearSlug}` : ''}_${Date.now()}`,
            className: cls,
            ...(targetTahun ? { tahunPelajaran: targetTahun } : {}),
            username: extra?.username ?? defaultWaliUsername(cls),
            waliEmail: extra?.waliEmail ?? '',
            passwordHash: '',
            fullName:
              extra?.fullName ?? (isDefaultClass ? store.school.waliKelasNama : `Wali Kelas ${cls}`),
            nip: extra?.nip ?? (isDefaultClass ? store.school.waliKelasNip : ''),
          };
          store.waliKelasAccounts.push(record);
        } else if (extra) {
          if (targetTahun) record.tahunPelajaran = targetTahun;
          if (extra.fullName) record.fullName = extra.fullName;
          if (extra.nip !== undefined) record.nip = extra.nip;
          if (extra.waliEmail !== undefined) record.waliEmail = extra.waliEmail;
          if (extra.username) record.username = extra.username;
        }

        if (!overwriteExisting && record.passwordHash) {
          continue;
        }

        let uname = sanitizeUsername(record.username) ?? defaultWaliUsername(cls);
        if (
          (store.adminAccount && store.adminAccount.username === uname) ||
          store.subjects.some((s) => s.teacherUsername.toLowerCase() === uname)
        ) {
          uname = `walikelas_${cls.toLowerCase().replace(/[^a-z0-9]/g, '') || 'kelas'}`;
        }
        record.username = uname;

        let pair = generatedByUsername.get(uname);
        if (!pair) {
          const plain = mode === 'uniform' ? customPassword : generateReadablePassword(8);
          pair = { plain, hash: hashPassword(plain) };
          generatedByUsername.set(uname, pair);
        }

        record.passwordHash = pair.hash;
        credentials.push({
          className: cls,
          fullName: record.fullName,
          username: uname,
          password: pair.plain,
        });
      }

      const clsSet = new Set<string>(store.school.classes ?? [store.school.kelas]);
      for (const cls of knownClasses) clsSet.add(cls);
      store.school.classes = Array.from(clsSet).filter(Boolean).sort((a, b) => a.localeCompare(b));

      writeStore(store);
      res.json({
        waliKelasAccounts: getClientWaliKelasList(store),
        credentials,
      });
    }
  );

  // --- Personal Input Rapor Jadi Account Management (Admin-only) ---
  app.post(
    '/api/admin/input-rapor-accounts',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const username = sanitizeUsername(req.body?.username);
      if (!username) {
        res.status(400).json({
          error: 'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).',
        });
        return;
      }

      const fullName = sanitizeStr(req.body?.fullName, 100, '');
      if (!fullName) {
        res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
        return;
      }

      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (!newPassword || newPassword.length < 6) {
        res.status(400).json({ error: 'Password minimal 6 karakter.' });
        return;
      }

      const store = readStore();
      if (!Array.isArray(store.inputRaporAccounts)) {
        store.inputRaporAccounts = [];
      }

      if (
        username === 'admin' ||
        (store.adminAccount && store.adminAccount.username === username) ||
        store.subjects.some((s) => s.teacherUsername.toLowerCase() === username) ||
        (store.waliKelasAccounts ?? []).some((w) => w.username.toLowerCase() === username) ||
        store.inputRaporAccounts.some((a) => a.username.toLowerCase() === username)
      ) {
        res.status(409).json({
          error: 'Username sudah dipakai oleh akun lain. Gunakan username berbeda.',
        });
        return;
      }

      const rawId = sanitizeStr(req.body?.id, 120, '').replace(/[^a-zA-Z0-9_-]/g, '_');
      const id =
        rawId || `irap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const email = sanitizeStr(req.body?.email, 120, '').toLowerCase();
      const note = sanitizeStr(req.body?.note, 160, '');
      const accountStatus = sanitizeAccountStatus(req.body?.accountStatus);
      const waliClassName =
        accountStatus === 'walikelas' ? sanitizeStr(req.body?.waliClassName, 30, '') : '';
      const active = req.body?.active !== false;

      const created: InputRaporAccountRecord = {
        id,
        username,
        email,
        passwordHash: hashPassword(newPassword),
        fullName,
        ...(note ? { note } : {}),
        ...(accountStatus ? { accountStatus } : {}),
        ...(waliClassName ? { waliClassName } : {}),
        active,
      };
      store.inputRaporAccounts.push(created);
      writeStore(store);

      res.json({
        account: toClientInputRaporAccount(created),
        inputRaporAccounts: getClientInputRaporList(store),
      });
    }
  );

  app.put(
    '/api/admin/input-rapor-accounts/:accountId',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const accountId = String(req.params.accountId);
      const username = sanitizeUsername(req.body?.username);
      if (!username) {
        res.status(400).json({
          error: 'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).',
        });
        return;
      }

      const fullName = sanitizeStr(req.body?.fullName, 100, '');
      if (!fullName) {
        res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
        return;
      }

      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (newPassword && newPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }

      const store = readStore();
      if (!Array.isArray(store.inputRaporAccounts)) {
        store.inputRaporAccounts = [];
      }

      if (
        username === 'admin' ||
        (store.adminAccount && store.adminAccount.username === username) ||
        store.subjects.some((s) => s.teacherUsername.toLowerCase() === username) ||
        (store.waliKelasAccounts ?? []).some((w) => w.username.toLowerCase() === username) ||
        store.inputRaporAccounts.some(
          (a) => a.id !== accountId && a.username.toLowerCase() === username
        )
      ) {
        res.status(409).json({
          error: 'Username sudah dipakai oleh akun lain.',
        });
        return;
      }

      let target = store.inputRaporAccounts.find((a) => a.id === accountId);
      if (!target) {
        if (!newPassword && req.body?.cloudMirror !== true) {
          res.status(404).json({ error: 'Akun tidak ditemukan.' });
          return;
        }
        target = {
          id: accountId,
          username,
          email: '',
          passwordHash: '',
          fullName,
          active: true,
        };
        store.inputRaporAccounts.push(target);
      }

      target.username = username;
      target.fullName = fullName;
      if (req.body?.email !== undefined) {
        target.email = sanitizeStr(req.body.email, 120, '').toLowerCase();
      }
      if (req.body?.note !== undefined) {
        target.note = sanitizeStr(req.body.note, 160, '');
      }
      if (req.body?.accountStatus !== undefined) {
        const nextStatus = sanitizeAccountStatus(req.body.accountStatus);
        if (nextStatus) {
          target.accountStatus = nextStatus;
        } else if (req.body.accountStatus === '' || req.body.accountStatus === null) {
          delete target.accountStatus;
        }
      }
      if (target.accountStatus !== 'walikelas') {
        delete target.waliClassName;
      } else if (req.body?.waliClassName !== undefined) {
        const nextWaliClass = sanitizeStr(req.body.waliClassName, 30, '');
        if (nextWaliClass) {
          target.waliClassName = nextWaliClass;
        } else {
          delete target.waliClassName;
        }
      }
      if (typeof req.body?.active === 'boolean') {
        target.active = req.body.active;
      }
      if (newPassword) {
        target.passwordHash = hashPassword(newPassword);
      }

      writeStore(store);
      res.json({
        account: toClientInputRaporAccount(target),
        inputRaporAccounts: getClientInputRaporList(store),
      });
    }
  );

  app.delete(
    '/api/admin/input-rapor-accounts/:accountId',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const accountId = String(req.params.accountId);
      const store = readStore();
      store.inputRaporAccounts = (store.inputRaporAccounts ?? []).filter((a) => a.id !== accountId);
      store.inputRaporEntries = (store.inputRaporEntries ?? []).filter(
        (e) => e.accountId !== accountId
      );
      writeStore(store);
      res.json({
        ok: true,
        inputRaporAccounts: getClientInputRaporList(store),
      });
    }
  );

  app.post(
    '/api/admin/restore',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const payload = req.body;
      if (!payload || !payload.school || !Array.isArray(payload.subjects) || !Array.isArray(payload.students)) {
        res.status(400).json({ error: 'Format data cadangan tidak valid.' });
        return;
      }

      const store = readStore();
      const prevSubjMap = new Map(store.subjects.map((s) => [s.id, s]));

      store.school = {
        appName: sanitizeStr(payload.school.appName, 60, store.school.appName || 'RaporSAS'),
        appLogoUrl:
          payload.school.appLogoUrl !== undefined
            ? sanitizeLogoUrl(payload.school.appLogoUrl)
            : sanitizeLogoUrl(store.school.appLogoUrl),
        appLogoPreset:
          payload.school.appLogoPreset !== undefined
            ? sanitizeLogoPreset(payload.school.appLogoPreset)
            : sanitizeLogoPreset(store.school.appLogoPreset),
        appLogoColor:
          payload.school.appLogoColor !== undefined
            ? sanitizeLogoColor(payload.school.appLogoColor)
            : sanitizeLogoColor(store.school.appLogoColor),
        namaSekolah: sanitizeStr(payload.school.namaSekolah, 120, store.school.namaSekolah),
        alamatSekolah: sanitizeStr(payload.school.alamatSekolah, 200, store.school.alamatSekolah),
        kelas: sanitizeStr(payload.school.kelas, 30, store.school.kelas),
        fase: sanitizeStr(payload.school.fase, 10, store.school.fase),
        semester: sanitizeStr(payload.school.semester, 10, store.school.semester),
        tahunPelajaran: sanitizeStr(payload.school.tahunPelajaran, 20, store.school.tahunPelajaran),
        kotaTanggal: sanitizeStr(payload.school.kotaTanggal, 80, store.school.kotaTanggal),
        waliKelasNama: sanitizeStr(payload.school.waliKelasNama, 100, store.school.waliKelasNama),
        waliKelasNip: sanitizeStr(payload.school.waliKelasNip, 40, ''),
        kepalaSekolahNama: sanitizeStr(
          payload.school.kepalaSekolahNama,
          100,
          store.school.kepalaSekolahNama
        ),
        kepalaSekolahNip: sanitizeStr(payload.school.kepalaSekolahNip, 40, ''),
        kkmDefault: Math.max(0, Math.min(100, Number(payload.school.kkmDefault) || 75)),
        classes: Array.isArray(payload.school.classes)
          ? Array.from(
              new Set<string>(
                (payload.school.classes as unknown[])
                  .map((c) => sanitizeStr(c, 30, ''))
                  .filter((c): c is string => Boolean(c))
              )
            ).slice(0, 60)
          : undefined,
      };

      if (payload.printOptions) {
        store.printOptions = {
          showOverallAverageRow: Boolean(payload.printOptions.showOverallAverageRow),
          showQrSignatures: Boolean(payload.printOptions.showQrSignatures),
          showParentSignLine: Boolean(payload.printOptions.showParentSignLine),
          paperSize: payload.printOptions.paperSize === 'F4' ? 'F4' : 'A4',
          reportFormat: payload.printOptions.reportFormat === 'rapor_akhir' ? 'rapor_akhir' : 'sumatif',
          fontSize: sanitizeFontSize(payload.printOptions.fontSize ?? store.printOptions.fontSize),
        };
      }

      store.subjects = payload.subjects.map((s: Record<string, unknown>, idx: number) => {
        const id = sanitizeStr(s.id, 120, `mapel_${idx + 1}`);
        const prev = prevSubjMap.get(id);
        return {
          id,
          name: sanitizeStr(s.name, 120, 'Mata Pelajaran'),
          group: sanitizeStr(s.group, 120, DEFAULT_GROUP),
          order: idx + 1,
          teacherUsername:
            sanitizeUsername(s.teacherUsername) ??
            prev?.teacherUsername ??
            `guru_${id.replace(/[^a-z0-9]/gi, '').toLowerCase()}`,
          teacherEmail: sanitizeStr(s.teacherEmail, 120, prev?.teacherEmail ?? '').toLowerCase(),
          teacherPasswordHash: prev?.teacherPasswordHash ?? '',
          teacherName: sanitizeStr(s.teacherName, 100, prev?.teacherName ?? ''),
          teacherNip: sanitizeStr(s.teacherNip, 40, prev?.teacherNip ?? ''),
        };
      });

      const prevStudentsById = new Map(store.students.map((st) => [st.id, st]));
      const prevInputEntries = [...(store.inputRaporEntries ?? [])];
      const subjIds = store.subjects.map((s) => s.id);
      store.students = payload.students.map((st: Record<string, unknown>, idx: number) => {
        const cleanScores: Record<string, number[]> = {};
        if (st.scores && typeof st.scores === 'object') {
          for (const [k, v] of Object.entries(st.scores)) {
            cleanScores[k] = sanitizeScores(v);
          }
        }
        const stuId = sanitizeStr(st.id, 120, `stu_${idx + 1}`);
        const prevStu = prevStudentsById.get(stuId);
        const att = (st.attendance ?? {}) as Record<string, unknown>;
        const cleanFinalScores = sanitizeFinalScores(st.finalScores);
        const cleanCompetencyNotes = sanitizeCompetencyNotes(st.competencyNotes);
        const cleanEkskul = sanitizeEkstrakurikuler(st.ekstrakurikuler);
        const cleanKokurikuler = sanitizeStr(st.kokurikuler, 1500, '');
        const cleanTanggapan = sanitizeStr(st.tanggapanOrangTua, 500, '');
        const lastInputByAccountId =
          sanitizeStr(st.lastInputByAccountId, 128, '') || prevStu?.lastInputByAccountId || '';
        const lastInputByUsername =
          sanitizeUsername(st.lastInputByUsername) ?? prevStu?.lastInputByUsername;
        return {
          id: stuId,
          name: sanitizeStr(st.name, 120, 'SISWA').toUpperCase(),
          nis: sanitizeStr(st.nis, 30, '-'),
          nisn: sanitizeStr(st.nisn, 30, ''),
          kelas: sanitizeStr(st.kelas, 30, store.school.kelas),
          ...(st.namaSekolah ? { namaSekolah: sanitizeStr(st.namaSekolah, 120, '') } : {}),
          ...(st.alamatSekolah ? { alamatSekolah: sanitizeStr(st.alamatSekolah, 200, '') } : {}),
          ...(st.fase ? { fase: sanitizeStr(st.fase, 10, '') } : {}),
          ...(st.semester ? { semester: sanitizeStr(st.semester, 10, '') } : {}),
          ...(st.tahunPelajaran ? { tahunPelajaran: sanitizeStr(st.tahunPelajaran, 20, '') } : {}),
          enrolledSubjectIds: Array.isArray(st.enrolledSubjectIds)
            ? st.enrolledSubjectIds.map(String)
            : [...subjIds],
          scores: cleanScores,
          ...(Object.keys(cleanFinalScores).length > 0 ? { finalScores: cleanFinalScores } : {}),
          ...(Object.keys(cleanCompetencyNotes).length > 0
            ? { competencyNotes: cleanCompetencyNotes }
            : {}),
          attendance: {
            sakit: Math.max(0, Number(att.sakit) || 0),
            izin: Math.max(0, Number(att.izin) || 0),
            tanpaKeterangan: Math.max(0, Number(att.tanpaKeterangan) || 0),
          },
          catatan: sanitizeStr(st.catatan, 500, ''),
          ...(cleanKokurikuler ? { kokurikuler: cleanKokurikuler } : {}),
          ...(cleanEkskul.length > 0 ? { ekstrakurikuler: cleanEkskul } : {}),
          ...(cleanTanggapan ? { tanggapanOrangTua: cleanTanggapan } : {}),
          ...(lastInputByAccountId ? { lastInputByAccountId } : {}),
          ...(lastInputByUsername ? { lastInputByUsername } : {}),
        };
      });

      if (Array.isArray(payload.waliKelasAccounts)) {
        const prevWaliMap = new Map(
          (store.waliKelasAccounts ?? []).map((w) => [
            waliYearKey(w.className, w.tahunPelajaran),
            w,
          ])
        );
        const restoredList: WaliKelasAccountRecord[] = [];
        for (const raw of payload.waliKelasAccounts as Array<Record<string, unknown>>) {
          if (!raw || typeof raw !== 'object') continue;
          const cls = sanitizeStr(raw.className, 30, '');
          if (!cls) continue;
          const yr = normalizeWaliYear(raw.tahunPelajaran);
          const key = waliYearKey(cls, yr);
          const prev = prevWaliMap.get(key);
          const yearSlug = yr.replace(/[^a-z0-9]/g, '');
          restoredList.push({
            id: sanitizeStr(
              raw.id,
              120,
              prev?.id ?? `wali_${cls.toLowerCase().replace(/[^a-z0-9]/g, '')}${yearSlug ? `_${yearSlug}` : ''}`
            ),
            className: cls,
            ...(yr ? { tahunPelajaran: yr } : {}),
            username: sanitizeUsername(raw.username) ?? prev?.username ?? defaultWaliUsername(cls),
            waliEmail: sanitizeStr(raw.waliEmail, 120, prev?.waliEmail ?? '').toLowerCase(),
            passwordHash: prev?.passwordHash ?? '',
            fullName: sanitizeStr(raw.fullName, 100, prev?.fullName ?? `Wali Kelas ${cls}`),
            nip: sanitizeStr(raw.nip, 40, prev?.nip ?? ''),
          });
          prevWaliMap.delete(key);
        }
        for (const remaining of prevWaliMap.values()) {
          restoredList.push(remaining);
        }
        store.waliKelasAccounts = restoredList;
      }

      if (Array.isArray(payload.inputRaporAccounts)) {
        const prevInputMap = new Map(
          (store.inputRaporAccounts ?? []).map((a) => [a.id, a])
        );
        const restoredInput: InputRaporAccountRecord[] = [];
        for (const raw of payload.inputRaporAccounts as Array<Record<string, unknown>>) {
          if (!raw || typeof raw !== 'object') continue;
          const id = sanitizeStr(raw.id, 120, '');
          const username = sanitizeUsername(raw.username);
          const fullName = sanitizeStr(raw.fullName, 100, '');
          if (!id || !username || !fullName) continue;
          const prev = prevInputMap.get(id);
          const restoredStatus =
            sanitizeAccountStatus(raw.accountStatus) ??
            sanitizeAccountStatus(prev?.accountStatus);
          const restoredWaliClass =
            restoredStatus === 'walikelas'
              ? sanitizeStr(raw.waliClassName, 30, '') || sanitizeStr(prev?.waliClassName, 30, '')
              : '';
          restoredInput.push({
            id,
            username,
            email: sanitizeStr(raw.email, 120, prev?.email ?? '').toLowerCase(),
            passwordHash: prev?.passwordHash ?? '',
            fullName,
            note: sanitizeStr(raw.note, 160, prev?.note ?? ''),
            ...(restoredStatus ? { accountStatus: restoredStatus } : {}),
            ...(restoredWaliClass ? { waliClassName: restoredWaliClass } : {}),
            active: raw.active !== false,
          });
          prevInputMap.delete(id);
        }
        for (const remaining of prevInputMap.values()) {
          restoredInput.push(remaining);
        }
        store.inputRaporAccounts = restoredInput;
      }

      const mergedEntriesMap = new Map<string, InputRaporEntryRecord>();
      for (const existing of prevInputEntries) {
        mergedEntriesMap.set(`${existing.accountId}__${existing.studentId}`, existing);
      }
      if (Array.isArray(payload.inputRaporEntries)) {
        for (const raw of payload.inputRaporEntries as Array<Record<string, unknown>>) {
          if (!raw || typeof raw !== 'object') continue;
          const accountId = sanitizeStr(raw.accountId, 128, '');
          const studentId = sanitizeStr(raw.studentId, 128, '');
          const studentName = sanitizeStr(raw.studentName, 120, '');
          if (!accountId || !studentId || !studentName) continue;
          const srcRaw = sanitizeStr(raw.source, 20, 'manual');
          const source: InputRaporEntryRecord['source'] =
            srcRaw === 'import' || srcRaw === 'sync' ? srcRaw : 'manual';
          const avgRaw =
            typeof raw.averageFinalScore === 'number' &&
            !Number.isNaN(raw.averageFinalScore) &&
            Number.isFinite(raw.averageFinalScore)
              ? Number(Math.max(0, Math.min(100, raw.averageFinalScore)).toFixed(2))
              : undefined;
          const enrolledIds = Array.isArray(raw.enrolledSubjectIds)
            ? raw.enrolledSubjectIds.map((v) => sanitizeStr(v, 128, '')).filter(Boolean).slice(0, 40)
            : [];
          const subjectEntries = sanitizeSubjectEntriesList(raw.subjectEntries);
          const kokurikuler = sanitizeStr(raw.kokurikuler, 1500, '');
          const ekstrakurikuler = sanitizeEkstrakurikuler(raw.ekstrakurikuler);
          const tanggapanOrangTua = sanitizeStr(raw.tanggapanOrangTua, 500, '');
          const nextEntry: InputRaporEntryRecord = {
            id: sanitizeStr(raw.id, 128, `${accountId}__${studentId}`),
            accountId,
            accountUsername: sanitizeUsername(raw.accountUsername) ?? 'operator',
            accountName: sanitizeStr(raw.accountName, 100, 'Operator'),
            studentId,
            studentName,
            nis: sanitizeStr(raw.nis, 30, '-'),
            ...(raw.nisn ? { nisn: sanitizeStr(raw.nisn, 30, '') } : {}),
            kelas: sanitizeStr(raw.kelas, 30, store.school.kelas),
            ...(raw.semester ? { semester: sanitizeStr(raw.semester, 10, '') } : {}),
            ...(raw.tahunPelajaran
              ? { tahunPelajaran: sanitizeStr(raw.tahunPelajaran, 20, '') }
              : {}),
            filledSubjectsCount: Math.max(0, Math.min(40, Number(raw.filledSubjectsCount) || 0)),
            ...(avgRaw !== undefined ? { averageFinalScore: avgRaw } : {}),
            ...(enrolledIds.length > 0 ? { enrolledSubjectIds: enrolledIds } : {}),
            ...(subjectEntries.length > 0 ? { subjectEntries } : {}),
            ...(kokurikuler ? { kokurikuler } : {}),
            ...(ekstrakurikuler.length > 0 ? { ekstrakurikuler } : {}),
            ...(tanggapanOrangTua ? { tanggapanOrangTua } : {}),
            sakit: Math.max(0, Math.min(365, Math.floor(Number(raw.sakit) || 0))),
            izin: Math.max(0, Math.min(365, Math.floor(Number(raw.izin) || 0))),
            tanpaKeterangan: Math.max(
              0,
              Math.min(365, Math.floor(Number(raw.tanpaKeterangan) || 0))
            ),
            catatan: sanitizeStr(raw.catatan, 500, ''),
            source,
            updatedAt: sanitizeStr(raw.updatedAt, 64, new Date().toISOString()),
          };
          const key = `${accountId}__${studentId}`;
          const prev = mergedEntriesMap.get(key);
          const prevMs = prev ? Date.parse(prev.updatedAt) || 0 : -1;
          const nextMs = Date.parse(nextEntry.updatedAt) || 0;
          if (!prev || nextMs >= prevMs) {
            mergedEntriesMap.set(key, nextEntry);
          }
        }
      }
      store.inputRaporEntries = Array.from(mergedEntriesMap.values()).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      );

      // Keep any server-only or orphan personal-account students referenced by retained inputRaporEntries
      // so Admin mirror restores never drop un-synced personal inputs.
      const restoredStudentIds = new Set(store.students.map((st) => st.id));
      for (const entry of store.inputRaporEntries) {
        if (!entry.studentId || restoredStudentIds.has(entry.studentId)) continue;
        const prevStu = prevStudentsById.get(entry.studentId);
        if (prevStu) {
          store.students.push({
            ...prevStu,
            lastInputByAccountId: prevStu.lastInputByAccountId || entry.accountId,
            lastInputByUsername: prevStu.lastInputByUsername || entry.accountUsername,
          });
        } else {
          store.students.push(synthesizeStudentFromInputRaporEntry(entry, store.school.kelas));
        }
        restoredStudentIds.add(entry.studentId);
      }

      // Preserve any un-flushed pending personal-account or teacher/wali updates so concurrent
      // mirror restores from Admin never clobber freshly submitted entries.
      for (const pendingItem of store.pendingInputRaporStudents ?? []) {
        const idx = store.students.findIndex((s) => s.id === pendingItem.student.id);
        if (idx >= 0) {
          store.students[idx] = pendingItem.student;
        } else {
          store.students.push(pendingItem.student);
        }
        if (pendingItem.accountId && pendingItem.username) {
          upsertServerInputRaporEntry(
            store,
            {
              id: pendingItem.accountId,
              username: pendingItem.username,
              fullName: pendingItem.displayName || pendingItem.username,
            },
            pendingItem.student,
            'sync',
            pendingItem.updatedAt
          );
        }
      }
      for (const pt of store.pendingTeacherScores ?? []) {
        const st = store.students.find((s) => s.id === pt.studentId);
        if (st) {
          st.scores[pt.subjectId] = pt.scores;
        }
      }
      for (const pw of store.pendingWaliNotes ?? []) {
        const st = store.students.find((s) => s.id === pw.studentId);
        if (st) {
          st.attendance = pw.attendance;
          st.catatan = pw.catatan;
        }
      }

      writeStore(store);
      res.json({
        school: store.school,
        printOptions: store.printOptions,
        subjects: store.subjects.map(toClientSubject),
        students: store.students,
        waliKelasAccounts: getClientWaliKelasList(store),
        inputRaporAccounts: getClientInputRaporList(store),
        inputRaporEntries: store.inputRaporEntries ?? [],
      });
    }
  );

  app.get(
    '/api/admin/pending-teacher-scores',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      res.json({ pending: store.pendingTeacherScores ?? [] });
    }
  );

  app.post(
    '/api/admin/pending-teacher-scores/ack',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const items: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
      const store = readStore();
      const ackKeys = new Set(
        items
          .filter((i): i is { studentId: string; subjectId: string; updatedAt: string } =>
            Boolean(i && typeof i === 'object')
          )
          .map((i) => `${String(i.studentId ?? '')}__${String(i.subjectId ?? '')}__${String(i.updatedAt ?? '')}`)
      );
      store.pendingTeacherScores = (store.pendingTeacherScores ?? []).filter(
        (p) => !ackKeys.has(`${p.studentId}__${p.subjectId}__${p.updatedAt}`)
      );
      writeStore(store);
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/admin/pending-wali-notes',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      res.json({ pending: store.pendingWaliNotes ?? [] });
    }
  );

  app.post(
    '/api/admin/pending-wali-notes/ack',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const items: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
      const store = readStore();
      const ackKeys = new Set(
        items
          .filter((i: unknown): i is { studentId: string; updatedAt: string } =>
            Boolean(i && typeof i === 'object')
          )
          .map((i) => `${String(i.studentId ?? '')}__${String(i.updatedAt ?? '')}`)
      );
      store.pendingWaliNotes = (store.pendingWaliNotes ?? []).filter(
        (p) => !ackKeys.has(`${p.studentId}__${p.updatedAt}`)
      );
      writeStore(store);
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/admin/pending-input-rapor-students',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      res.json({ pending: store.pendingInputRaporStudents ?? [] });
    }
  );

  app.post(
    '/api/admin/pending-input-rapor-students/ack',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const items: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
      const store = readStore();
      const ackKeys = new Set(
        items
          .filter((i: unknown): i is { studentId: string; updatedAt: string } =>
            Boolean(i && typeof i === 'object')
          )
          .map((i) => `${String(i.studentId ?? '')}__${String(i.updatedAt ?? '')}`)
      );
      store.pendingInputRaporStudents = (store.pendingInputRaporStudents ?? []).filter(
        (p) => !ackKeys.has(`${p.student.id}__${p.updatedAt}`)
      );
      writeStore(store);
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/admin/reset',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const prevStore = readStore();
      const fresh = createInitialStore();
      fresh.adminAccount = prevStore.adminAccount;

      const prevMap = new Map(prevStore.subjects.map((s) => [s.id, s]));
      for (const s of fresh.subjects) {
        const old = prevMap.get(s.id);
        if (old) {
          s.teacherUsername = old.teacherUsername;
          s.teacherPasswordHash = old.teacherPasswordHash;
          s.teacherName = old.teacherName;
          s.teacherNip = old.teacherNip;
        }
      }

      const prevWaliMap = new Map(
        (prevStore.waliKelasAccounts ?? []).map((w) => [
          waliYearKey(w.className, w.tahunPelajaran),
          w,
        ])
      );
      const preservedWali: WaliKelasAccountRecord[] = [...(fresh.waliKelasAccounts ?? [])];
      const freshWaliKeys = new Set(
        preservedWali.map((w) => waliYearKey(w.className, w.tahunPelajaran))
      );
      for (const w of preservedWali) {
        const old = prevWaliMap.get(waliYearKey(w.className, w.tahunPelajaran));
        if (old) {
          w.username = old.username;
          w.passwordHash = old.passwordHash;
          w.fullName = old.fullName;
          w.nip = old.nip;
          if (old.tahunPelajaran) w.tahunPelajaran = old.tahunPelajaran;
        }
      }
      for (const [k, old] of prevWaliMap.entries()) {
        if (!freshWaliKeys.has(k)) {
          preservedWali.push(old);
        }
      }
      fresh.waliKelasAccounts = preservedWali;

      fresh.inputRaporAccounts = prevStore.inputRaporAccounts ?? [];
      fresh.inputRaporEntries = [];
      fresh.googleSheetConfig = prevStore.googleSheetConfig ?? null;
      fresh.appsScriptConfig = prevStore.appsScriptConfig ?? null;

      writeStore(fresh);
      res.json({
        school: fresh.school,
        printOptions: fresh.printOptions,
        subjects: fresh.subjects.map(toClientSubject),
        students: fresh.students,
        waliKelasAccounts: getClientWaliKelasList(fresh),
        inputRaporAccounts: getClientInputRaporList(fresh),
        inputRaporEntries: [],
      });
    }
  );

  app.get(
    '/api/admin/google-sheet',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      res.json({ googleSheetConfig: store.googleSheetConfig ?? null });
    }
  );

  app.put(
    '/api/admin/google-sheet',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const spreadsheetId = sanitizeStr(req.body?.spreadsheetId, 128, '');
      if (!/^[a-zA-Z0-9_-]{10,128}$/.test(spreadsheetId)) {
        res.status(400).json({ error: 'ID Google Spreadsheet tidak valid.' });
        return;
      }

      const rawUrl = sanitizeStr(req.body?.spreadsheetUrl, 300, '');
      const spreadsheetUrl = rawUrl.startsWith('https://docs.google.com/spreadsheets/')
        ? rawUrl
        : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      const title = sanitizeStr(req.body?.title, 160, 'Database RaporSAS');
      const lastSyncedAt = sanitizeStr(req.body?.lastSyncedAt, 64, '') || null;
      const linkedByEmail = sanitizeStr(req.body?.linkedByEmail, 120, '').toLowerCase();

      const nextConfig: GoogleSheetConfigRecord = {
        spreadsheetId,
        spreadsheetUrl,
        title,
        lastSyncedAt,
        ...(linkedByEmail ? { linkedByEmail } : {}),
      };

      const store = readStore();
      store.googleSheetConfig = nextConfig;
      writeStore(store);
      res.json({ googleSheetConfig: nextConfig });
    }
  );

  app.delete(
    '/api/admin/google-sheet',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      store.googleSheetConfig = null;
      writeStore(store);
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/admin/apps-script-config',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      res.json({ appsScriptConfig: store.appsScriptConfig ?? null });
    }
  );

  app.put(
    '/api/admin/apps-script-config',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const rawUrl = sanitizeStr(req.body?.webAppUrl, 400, '');
      if (!isValidAppsScriptWebAppUrl(rawUrl)) {
        res.status(400).json({
          error:
            'URL Web App Apps Script tidak valid. Gunakan URL https://script.google.com/macros/s/.../exec.',
        });
        return;
      }
      const nextConfig: AppsScriptConfigRecord = {
        webAppUrl: rawUrl.trim(),
        secretKey: sanitizeStr(req.body?.secretKey, 160, ''),
        autoSyncEnabled: req.body?.autoSyncEnabled !== false,
        ...(sanitizeStr(req.body?.spreadsheetTitle, 160, '')
          ? { spreadsheetTitle: sanitizeStr(req.body?.spreadsheetTitle, 160, '') }
          : {}),
        ...(sanitizeStr(req.body?.spreadsheetUrl, 300, '').startsWith(
          'https://docs.google.com/spreadsheets/'
        )
          ? { spreadsheetUrl: sanitizeStr(req.body?.spreadsheetUrl, 300, '') }
          : {}),
        lastSyncedAt: sanitizeStr(req.body?.lastSyncedAt, 64, '') || null,
        lastSyncSummary: sanitizeStr(req.body?.lastSyncSummary, 240, '') || null,
        lastSyncError: sanitizeStr(req.body?.lastSyncError, 240, '') || null,
      };
      const store = readStore();
      store.appsScriptConfig = nextConfig;
      writeStore(store);
      res.json({ appsScriptConfig: nextConfig });
    }
  );

  app.delete(
    '/api/admin/apps-script-config',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const store = readStore();
      store.appsScriptConfig = null;
      writeStore(store);
      res.json({ ok: true });
    }
  );

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
    res.status(500).json({ error: message });
  });

  return app;
}
