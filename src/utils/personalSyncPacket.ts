import {
  EkstrakurikulerItem,
  InputRaporAccount,
  InputRaporEntry,
  InputRaporSubjectScoreEntry,
  Student,
  Subject,
} from '../types/sas';

export const PERSONAL_SYNC_FORMAT = 'raporsas-personal-sync';
export const PERSONAL_SYNC_VERSION = 1;
export const PERSONAL_SYNC_CODE_PREFIX = 'RSYNC1:';
const MAX_PACKET_BYTES = 2 * 1024 * 1024; // 2 MB hard cap
const MAX_STUDENTS = 300;
const MAX_ENTRIES = 300;
const MAX_SUBJECT_ENTRIES = 40;
const MAX_EKSKUL_ITEMS = 10;
const MAX_SYNC_CODE_CHARS = 180_000;
const LOCAL_BACKUP_PREFIX = 'raporsas_personal_backup_';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_USERNAME_RE = /^[a-z0-9._-]{3,40}$/;

export interface PersonalSyncPacketAccount {
  id: string;
  username: string;
  fullName: string;
}

export interface PersonalSyncPacket {
  format: typeof PERSONAL_SYNC_FORMAT;
  version: typeof PERSONAL_SYNC_VERSION;
  exportedAt: string;
  account: PersonalSyncPacketAccount;
  schoolClasses: string[];
  students: Student[];
  inputRaporEntries: InputRaporEntry[];
}

interface LocalPersonalBackupStore {
  updatedAt: string;
  account: PersonalSyncPacketAccount;
  students: Student[];
  inputRaporEntries: InputRaporEntry[];
}

function clampText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeSafeId(raw: unknown, prefix: string): string {
  if (typeof raw === 'string') {
    const cleaned = raw
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 128);
    if (cleaned && SAFE_ID_RE.test(cleaned)) return cleaned;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function sanitizeSyncUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const lower = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 40);
  return SAFE_USERNAME_RE.test(lower) ? lower : '';
}

function sanitizeScoreMap(raw: unknown): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_SUBJECT_ENTRIES) break;
    if (!SAFE_ID_RE.test(k) || !Array.isArray(v)) continue;
    const nums = v
      .slice(0, 20)
      .map((item) => Number(item))
      .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100)
      .map((n) => Number(n.toFixed(2)));
    if (nums.length > 0) {
      out[k] = nums;
      count += 1;
    }
  }
  return out;
}

function sanitizeFinalScores(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_SUBJECT_ENTRIES) break;
    if (!SAFE_ID_RE.test(k)) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0 && n <= 100) {
      out[k] = Number(n.toFixed(2));
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

function sanitizeCompetencyNotes(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_SUBJECT_ENTRIES) break;
    if (!SAFE_ID_RE.test(k) || typeof v !== 'string') continue;
    const cleaned = clampText(v, 1000, '');
    if (cleaned) {
      out[k] = cleaned;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

function sanitizeEkstrakurikuler(raw: unknown): EkstrakurikulerItem[] {
  if (!Array.isArray(raw)) return [];
  const out: EkstrakurikulerItem[] = [];
  for (const item of raw) {
    if (out.length >= MAX_EKSKUL_ITEMS) break;
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const name = clampText(row.name, 120, '');
    const description = clampText(row.description, 300, '');
    if (name || description) out.push({ name, description });
  }
  return out;
}

function sanitizeSubjectEntries(raw: unknown): InputRaporSubjectScoreEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: InputRaporSubjectScoreEntry[] = [];
  for (const item of raw) {
    if (out.length >= MAX_SUBJECT_ENTRIES) break;
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const subjectId = typeof row.subjectId === 'string' && SAFE_ID_RE.test(row.subjectId)
      ? row.subjectId
      : '';
    const subjectName = clampText(row.subjectName, 120, subjectId);
    if (!subjectId || !subjectName) continue;
    const rawScore = row.finalScore;
    const finalScore =
      rawScore !== undefined && rawScore !== null && Number.isFinite(Number(rawScore))
        ? Number(clampNum(rawScore, 0, 100, 0).toFixed(2))
        : undefined;
    const competencyNote = clampText(row.competencyNote, 1000, '');
    out.push({
      subjectId,
      subjectName,
      ...(finalScore !== undefined ? { finalScore } : {}),
      competencyNote,
    });
  }
  return out;
}

function sanitizeStudent(
  raw: unknown,
  fallbackAccount: PersonalSyncPacketAccount
): Student | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const name = clampText(row.name, 120, '').toUpperCase();
  if (!name) return null;
  const id = sanitizeSafeId(row.id, 'stu');
  const att = (row.attendance && typeof row.attendance === 'object'
    ? row.attendance
    : {}) as Record<string, unknown>;
  const finalScores = sanitizeFinalScores(row.finalScores);
  const competencyNotes = sanitizeCompetencyNotes(row.competencyNotes);
  const ekstrakurikuler = sanitizeEkstrakurikuler(row.ekstrakurikuler);
  const kokurikuler = clampText(row.kokurikuler, 1500, '');
  const tanggapanOrangTua = clampText(row.tanggapanOrangTua, 500, '');
  const enrolledSubjectIds = Array.isArray(row.enrolledSubjectIds)
    ? row.enrolledSubjectIds
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => SAFE_ID_RE.test(v))
        .slice(0, MAX_SUBJECT_ENTRIES)
    : [];

  return {
    id,
    name,
    nis: clampText(row.nis, 30, '-'),
    nisn: clampText(row.nisn, 30, ''),
    kelas: clampText(row.kelas, 30, 'X-1'),
    ...(clampText(row.namaSekolah, 120, '')
      ? { namaSekolah: clampText(row.namaSekolah, 120, '').toUpperCase() }
      : {}),
    ...(clampText(row.alamatSekolah, 200, '')
      ? { alamatSekolah: clampText(row.alamatSekolah, 200, '').toUpperCase() }
      : {}),
    ...(clampText(row.fase, 10, '') ? { fase: clampText(row.fase, 10, '') } : {}),
    ...(clampText(row.semester, 10, '') ? { semester: clampText(row.semester, 10, '') } : {}),
    ...(clampText(row.tahunPelajaran, 20, '')
      ? { tahunPelajaran: clampText(row.tahunPelajaran, 20, '') }
      : {}),
    enrolledSubjectIds,
    scores: sanitizeScoreMap(row.scores),
    ...(finalScores ? { finalScores } : {}),
    ...(competencyNotes ? { competencyNotes } : {}),
    attendance: {
      sakit: Math.floor(clampNum(att.sakit, 0, 365, 0)),
      izin: Math.floor(clampNum(att.izin, 0, 365, 0)),
      tanpaKeterangan: Math.floor(clampNum(att.tanpaKeterangan, 0, 365, 0)),
    },
    catatan: clampText(row.catatan, 500, ''),
    ...(kokurikuler ? { kokurikuler } : {}),
    ...(ekstrakurikuler.length > 0 ? { ekstrakurikuler } : {}),
    ...(tanggapanOrangTua ? { tanggapanOrangTua } : {}),
    lastInputByAccountId: fallbackAccount.id,
    lastInputByUsername: fallbackAccount.username,
  };
}

function sanitizeEntry(
  raw: unknown,
  fallbackAccount: PersonalSyncPacketAccount
): InputRaporEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const studentId =
    typeof row.studentId === 'string' && SAFE_ID_RE.test(row.studentId)
      ? row.studentId
      : '';
  const studentName = clampText(row.studentName, 120, '').toUpperCase();
  if (!studentId || !studentName) return null;
  const subjectEntries = sanitizeSubjectEntries(row.subjectEntries);
  const avgRaw = row.averageFinalScore;
  const averageFinalScore =
    avgRaw !== undefined && avgRaw !== null && Number.isFinite(Number(avgRaw))
      ? Number(clampNum(avgRaw, 0, 100, 0).toFixed(2))
      : undefined;
  const ekstrakurikuler = sanitizeEkstrakurikuler(row.ekstrakurikuler);
  const kokurikuler = clampText(row.kokurikuler, 1500, '');
  const tanggapanOrangTua = clampText(row.tanggapanOrangTua, 500, '');
  const enrolledSubjectIds = Array.isArray(row.enrolledSubjectIds)
    ? row.enrolledSubjectIds
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => SAFE_ID_RE.test(v))
        .slice(0, MAX_SUBJECT_ENTRIES)
    : undefined;
  const rawUpdatedAt = clampText(row.updatedAt, 40, '');
  const updatedAt = rawUpdatedAt && !Number.isNaN(Date.parse(rawUpdatedAt))
    ? new Date(rawUpdatedAt).toISOString()
    : new Date().toISOString();

  return {
    id: studentId,
    accountId: fallbackAccount.id,
    accountUsername: fallbackAccount.username,
    accountName: fallbackAccount.fullName,
    studentId,
    studentName,
    nis: clampText(row.nis, 30, '-'),
    ...(clampText(row.nisn, 30, '') ? { nisn: clampText(row.nisn, 30, '') } : {}),
    kelas: clampText(row.kelas, 30, 'X-1'),
    ...(clampText(row.semester, 10, '') ? { semester: clampText(row.semester, 10, '') } : {}),
    ...(clampText(row.tahunPelajaran, 20, '')
      ? { tahunPelajaran: clampText(row.tahunPelajaran, 20, '') }
      : {}),
    filledSubjectsCount: Math.floor(
      clampNum(row.filledSubjectsCount, 0, MAX_SUBJECT_ENTRIES, subjectEntries.length)
    ),
    ...(averageFinalScore !== undefined ? { averageFinalScore } : {}),
    ...(enrolledSubjectIds && enrolledSubjectIds.length > 0 ? { enrolledSubjectIds } : {}),
    ...(subjectEntries.length > 0 ? { subjectEntries } : {}),
    ...(kokurikuler ? { kokurikuler } : {}),
    ...(ekstrakurikuler.length > 0 ? { ekstrakurikuler } : {}),
    ...(tanggapanOrangTua ? { tanggapanOrangTua } : {}),
    sakit: Math.floor(clampNum(row.sakit, 0, 365, 0)),
    izin: Math.floor(clampNum(row.izin, 0, 365, 0)),
    tanpaKeterangan: Math.floor(clampNum(row.tanpaKeterangan, 0, 365, 0)),
    catatan: clampText(row.catatan, 500, ''),
    source: 'sync',
    updatedAt,
  };
}

export function buildSyntheticEntryFromStudent(
  student: Student,
  account: PersonalSyncPacketAccount,
  subjects: Subject[],
  updatedAt = new Date().toISOString()
): InputRaporEntry {
  const nameById = new Map<string, string>();
  for (const s of subjects) {
    nameById.set(s.id, s.name);
  }
  const orderedIds = Array.from(
    new Set([
      ...subjects.map((s) => s.id),
      ...Object.keys(student.finalScores ?? {}),
      ...Object.keys(student.competencyNotes ?? {}),
    ])
  );
  const subjectEntries: InputRaporSubjectScoreEntry[] = [];
  let sum = 0;
  let scoreCount = 0;
  for (const subId of orderedIds) {
    if (!SAFE_ID_RE.test(subId)) continue;
    const rawScore = student.finalScores?.[subId];
    const hasScore = typeof rawScore === 'number' && Number.isFinite(rawScore);
    const note = clampText(student.competencyNotes?.[subId], 1000, '');
    if (!hasScore && !note) continue;
    if (hasScore) {
      sum += rawScore;
      scoreCount += 1;
    }
    subjectEntries.push({
      subjectId: subId,
      subjectName: clampText(nameById.get(subId), 120, subId),
      ...(hasScore ? { finalScore: Number(clampNum(rawScore, 0, 100, 0).toFixed(2)) } : {}),
      competencyNote: note,
    });
    if (subjectEntries.length >= MAX_SUBJECT_ENTRIES) break;
  }

  return {
    id: student.id,
    accountId: account.id,
    accountUsername: account.username,
    accountName: account.fullName,
    studentId: student.id,
    studentName: student.name,
    nis: student.nis || '-',
    ...(student.nisn ? { nisn: student.nisn } : {}),
    kelas: student.kelas || 'X-1',
    ...(student.semester ? { semester: student.semester } : {}),
    ...(student.tahunPelajaran ? { tahunPelajaran: student.tahunPelajaran } : {}),
    filledSubjectsCount: subjectEntries.length,
    ...(scoreCount > 0 ? { averageFinalScore: Number((sum / scoreCount).toFixed(2)) } : {}),
    ...(student.enrolledSubjectIds.length > 0
      ? { enrolledSubjectIds: student.enrolledSubjectIds.slice(0, MAX_SUBJECT_ENTRIES) }
      : {}),
    ...(subjectEntries.length > 0 ? { subjectEntries } : {}),
    ...(student.kokurikuler ? { kokurikuler: student.kokurikuler } : {}),
    ...(student.ekstrakurikuler?.length ? { ekstrakurikuler: student.ekstrakurikuler } : {}),
    ...(student.tanggapanOrangTua ? { tanggapanOrangTua: student.tanggapanOrangTua } : {}),
    sakit: Math.floor(clampNum(student.attendance?.sakit, 0, 365, 0)),
    izin: Math.floor(clampNum(student.attendance?.izin, 0, 365, 0)),
    tanpaKeterangan: Math.floor(clampNum(student.attendance?.tanpaKeterangan, 0, 365, 0)),
    catatan: clampText(student.catatan, 500, ''),
    source: 'sync',
    updatedAt,
  };
}

function getBackupStorageKey(username: string): string {
  const safe = sanitizeSyncUsername(username) || 'operator';
  return `${LOCAL_BACKUP_PREFIX}${safe}`;
}

export function loadPersonalLocalBackup(username: string): LocalPersonalBackupStore | null {
  try {
    const raw = localStorage.getItem(getBackupStorageKey(username));
    if (!raw || raw.length > MAX_PACKET_BYTES) return null;
    const parsed = JSON.parse(raw) as Partial<LocalPersonalBackupStore>;
    const cleanUname = sanitizeSyncUsername(parsed.account?.username || username);
    if (!cleanUname) return null;
    const account: PersonalSyncPacketAccount = {
      id: sanitizeSafeId(parsed.account?.id, `irap_${cleanUname}`),
      username: cleanUname,
      fullName: clampText(parsed.account?.fullName, 100, cleanUname),
    };
    const students = Array.isArray(parsed.students)
      ? parsed.students
          .slice(0, MAX_STUDENTS)
          .map((s) => sanitizeStudent(s, account))
          .filter((s): s is Student => Boolean(s))
      : [];
    const inputRaporEntries = Array.isArray(parsed.inputRaporEntries)
      ? parsed.inputRaporEntries
          .slice(0, MAX_ENTRIES)
          .map((e) => sanitizeEntry(e, account))
          .filter((e): e is InputRaporEntry => Boolean(e))
      : [];
    return {
      updatedAt: clampText(parsed.updatedAt, 40, new Date().toISOString()),
      account,
      students,
      inputRaporEntries,
    };
  } catch {
    return null;
  }
}

export function loadAllPersonalLocalBackups(): {
  inputRaporAccounts: InputRaporAccount[];
  students: Student[];
  inputRaporEntries: InputRaporEntry[];
  schoolClasses: string[];
} {
  const accountsById = new Map<string, InputRaporAccount>();
  const studentsById = new Map<string, Student>();
  const entriesByKey = new Map<string, InputRaporEntry>();
  const classesSet = new Set<string>();

  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(LOCAL_BACKUP_PREFIX)) continue;
      const uname = key.slice(LOCAL_BACKUP_PREFIX.length);
      const backup = loadPersonalLocalBackup(uname);
      if (!backup) continue;
      const acc = backup.account;
      accountsById.set(acc.id, {
        id: acc.id,
        username: acc.username,
        email: '',
        fullName: acc.fullName || acc.username,
        note: 'Ditarik dari cadangan lokal browser',
        active: true,
        hasPassword: false,
      });
      for (const st of backup.students) {
        if (st.kelas?.trim()) classesSet.add(st.kelas.trim());
        studentsById.set(st.id, {
          ...st,
          lastInputByAccountId: st.lastInputByAccountId || acc.id,
          lastInputByUsername: st.lastInputByUsername || acc.username,
        });
      }
      for (const entry of backup.inputRaporEntries) {
        if (entry.kelas?.trim()) classesSet.add(entry.kelas.trim());
        const eKey = `${entry.accountId}__${entry.studentId}`;
        const prev = entriesByKey.get(eKey);
        if (!prev || (entry.updatedAt ?? '') >= (prev.updatedAt ?? '')) {
          entriesByKey.set(eKey, entry);
        }
      }
    }
  } catch {
    // Ignore storage access errors
  }

  return {
    inputRaporAccounts: Array.from(accountsById.values()),
    students: Array.from(studentsById.values()),
    inputRaporEntries: Array.from(entriesByKey.values()),
    schoolClasses: Array.from(classesSet).sort((a, b) => a.localeCompare(b)),
  };
}

export function savePersonalLocalBackup(
  account: PersonalSyncPacketAccount,
  student: Student,
  subjects: Subject[]
): void {
  try {
    const cleanUname = sanitizeSyncUsername(account.username);
    if (!cleanUname) return;
    const normalizedAcc: PersonalSyncPacketAccount = {
      id: sanitizeSafeId(account.id, `irap_${cleanUname}`),
      username: cleanUname,
      fullName: clampText(account.fullName, 100, cleanUname),
    };
    const existing = loadPersonalLocalBackup(cleanUname);
    const nowIso = new Date().toISOString();
    const stuMap = new Map<string, Student>();
    for (const s of existing?.students ?? []) stuMap.set(s.id, s);
    stuMap.set(student.id, {
      ...student,
      lastInputByAccountId: normalizedAcc.id,
      lastInputByUsername: normalizedAcc.username,
    });
    const entryMap = new Map<string, InputRaporEntry>();
    for (const e of existing?.inputRaporEntries ?? []) entryMap.set(e.studentId, e);
    entryMap.set(
      student.id,
      buildSyntheticEntryFromStudent(student, normalizedAcc, subjects, nowIso)
    );
    const payload: LocalPersonalBackupStore = {
      updatedAt: nowIso,
      account: normalizedAcc,
      students: Array.from(stuMap.values()).slice(-MAX_STUDENTS),
      inputRaporEntries: Array.from(entryMap.values()).slice(-MAX_ENTRIES),
    };
    localStorage.setItem(getBackupStorageKey(cleanUname), JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function studentHasPersonalReportData(st: Student): boolean {
  return (
    Object.keys(st.finalScores ?? {}).length > 0 ||
    Object.keys(st.competencyNotes ?? {}).length > 0 ||
    Boolean(st.kokurikuler?.trim()) ||
    Boolean(st.ekstrakurikuler?.length) ||
    Boolean(st.tanggapanOrangTua?.trim())
  );
}

export function buildPersonalSyncPacket(params: {
  accountId?: string;
  username: string;
  displayName: string;
  students: Student[];
  subjects: Subject[];
  inputRaporEntries: InputRaporEntry[];
}): PersonalSyncPacket {
  const cleanUname = sanitizeSyncUsername(params.username) || 'operator';
  const backup = loadPersonalLocalBackup(cleanUname);
  const account: PersonalSyncPacketAccount = {
    id: sanitizeSafeId(params.accountId || backup?.account.id, `irap_${cleanUname}`),
    username: cleanUname,
    fullName: clampText(params.displayName || backup?.account.fullName, 100, cleanUname),
  };

  const entryByStuId = new Map<string, InputRaporEntry>();
  for (const e of backup?.inputRaporEntries ?? []) {
    entryByStuId.set(e.studentId, e);
  }
  for (const e of params.inputRaporEntries) {
    const matchesAccount =
      e.accountId === account.id ||
      (e.accountUsername || '').trim().toLowerCase() === cleanUname;
    if (!matchesAccount) continue;
    const prev = entryByStuId.get(e.studentId);
    if (!prev || (e.updatedAt ?? '') >= (prev.updatedAt ?? '')) {
      entryByStuId.set(e.studentId, {
        ...e,
        accountId: account.id,
        accountUsername: account.username,
        accountName: account.fullName,
      });
    }
  }

  const stuById = new Map<string, Student>();
  for (const s of backup?.students ?? []) {
    stuById.set(s.id, s);
  }
  for (const s of params.students) {
    const isAttributed =
      s.lastInputByAccountId === account.id ||
      (s.lastInputByUsername || '').trim().toLowerCase() === cleanUname ||
      entryByStuId.has(s.id);
    if (!isAttributed) continue;
    stuById.set(s.id, {
      ...s,
      lastInputByAccountId: account.id,
      lastInputByUsername: account.username,
    });
  }

  // Fallback: if operator hasn't tagged any student explicitly yet, include students with rapor akhir data
  if (stuById.size === 0) {
    for (const s of params.students) {
      if (studentHasPersonalReportData(s)) {
        stuById.set(s.id, {
          ...s,
          lastInputByAccountId: account.id,
          lastInputByUsername: account.username,
        });
      }
    }
  }

  const students = Array.from(stuById.values()).slice(0, MAX_STUDENTS);
  const nowIso = new Date().toISOString();
  for (const s of students) {
    if (!entryByStuId.has(s.id)) {
      entryByStuId.set(s.id, buildSyntheticEntryFromStudent(s, account, params.subjects, nowIso));
    }
  }
  const entries = Array.from(entryByStuId.values()).slice(0, MAX_ENTRIES);
  const classSet = new Set<string>();
  for (const s of students) {
    if (s.kelas?.trim()) classSet.add(s.kelas.trim());
  }
  for (const e of entries) {
    if (e.kelas?.trim()) classSet.add(e.kelas.trim());
  }

  return {
    format: PERSONAL_SYNC_FORMAT,
    version: PERSONAL_SYNC_VERSION,
    exportedAt: nowIso,
    account,
    schoolClasses: Array.from(classSet).sort((a, b) => a.localeCompare(b)),
    students,
    inputRaporEntries: entries,
  };
}

export function encodePersonalSyncCode(packet: PersonalSyncPacket): string {
  const json = JSON.stringify(packet);
  const bytes = new TextEncoder().encode(json);
  if (bytes.byteLength > MAX_PACKET_BYTES) {
    throw new Error('Ukuran data terlalu besar untuk disalin sebagai kode. Silakan unduh file .json.');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64url = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const code = `${PERSONAL_SYNC_CODE_PREFIX}${base64url}`;
  if (code.length > MAX_SYNC_CODE_CHARS) {
    throw new Error('Kode sinkron terlalu panjang untuk WhatsApp/pesan. Gunakan tombol Unduh Paket (.json).');
  }
  return code;
}

export function parsePersonalSyncInput(rawText: string): PersonalSyncPacket {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Isi kode sinkron atau pilih file paket .json terlebih dahulu.');
  }
  if (trimmed.length > MAX_PACKET_BYTES * 1.5) {
    throw new Error('Ukuran paket sinkron melebihi batas maksimal 2 MB.');
  }

  let jsonText = trimmed;
  if (trimmed.startsWith(PERSONAL_SYNC_CODE_PREFIX)) {
    const b64url = trimmed.slice(PERSONAL_SYNC_CODE_PREFIX.length).replace(/\s+/g, '');
    const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    let binary = '';
    try {
      binary = atob(padded);
    } catch {
      throw new Error('Kode sinkron rusak atau terpotong. Pastikan menyalin seluruh kode dari awal sampai akhir.');
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    jsonText = new TextDecoder().decode(bytes);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Format paket sinkron tidak valid. Gunakan file .json atau kode RSYNC1: dari akun personal.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Struktur paket sinkron tidak valid.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format !== PERSONAL_SYNC_FORMAT || obj.version !== PERSONAL_SYNC_VERSION) {
    throw new Error('File/kode ini bukan Paket Sinkron Akun Personal RaporSAS yang valid.');
  }

  const accRaw = (obj.account && typeof obj.account === 'object'
    ? obj.account
    : {}) as Record<string, unknown>;
  const username = sanitizeSyncUsername(accRaw.username);
  if (!username) {
    throw new Error('Username akun personal pada paket sinkron tidak valid.');
  }
  const account: PersonalSyncPacketAccount = {
    id: sanitizeSafeId(accRaw.id, `irap_${username}`),
    username,
    fullName: clampText(accRaw.fullName, 100, username),
  };

  const rawStudents = Array.isArray(obj.students) ? obj.students : [];
  const rawEntries = Array.isArray(obj.inputRaporEntries) ? obj.inputRaporEntries : [];
  const students = rawStudents
    .slice(0, MAX_STUDENTS)
    .map((s) => sanitizeStudent(s, account))
    .filter((s): s is Student => Boolean(s));
  const inputRaporEntries = rawEntries
    .slice(0, MAX_ENTRIES)
    .map((e) => sanitizeEntry(e, account))
    .filter((e): e is InputRaporEntry => Boolean(e));

  if (students.length === 0 && inputRaporEntries.length === 0) {
    throw new Error('Paket sinkron kosong — belum ada data siswa atau nilai rapor di dalamnya.');
  }

  const schoolClasses = Array.isArray(obj.schoolClasses)
    ? Array.from(
        new Set(
          obj.schoolClasses
            .map((c) => clampText(c, 30, ''))
            .filter(Boolean)
        )
      ).slice(0, 60)
    : [];

  return {
    format: PERSONAL_SYNC_FORMAT,
    version: PERSONAL_SYNC_VERSION,
    exportedAt: clampText(obj.exportedAt, 40, new Date().toISOString()),
    account,
    schoolClasses,
    students,
    inputRaporEntries,
  };
}

export function buildAccountRecordFromPacket(
  packet: PersonalSyncPacket,
  existingAccounts: InputRaporAccount[]
): InputRaporAccount {
  const uname = packet.account.username.toLowerCase();
  const matched = existingAccounts.find(
    (a) =>
      a.id === packet.account.id ||
      a.username.trim().toLowerCase() === uname
  );
  if (matched) return matched;
  return {
    id: packet.account.id,
    username: uname,
    email: '',
    fullName: packet.account.fullName || uname,
    note: 'Diimpor dari paket sinkron akun personal',
    active: true,
    hasPassword: false,
  };
}
