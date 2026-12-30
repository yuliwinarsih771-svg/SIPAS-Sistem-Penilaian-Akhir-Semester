import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AdminEmailAccess,
  AuthUser,
  EkstrakurikulerItem,
  InputRaporAccount,
  InputRaporEntry,
  InputRaporSubjectScoreEntry,
  PersonalAccountStatus,
  PrintOptions,
  normalizePersonalAccountStatus,
  SasDatabase,
  SchoolClass,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';
import { ImportStudentPayloadItem } from './apiClient';
import { isValidCredentialUsername } from '../utils/passwordHash';
import {
  DEFAULT_REPORT_FONT_SIZE,
  PILIHAN_SUBJECT_GROUP,
  normalizeReportFontSize,
  resolveRaporAkhirSubjects,
  sanitizeAppLogoColor,
  sanitizeAppLogoPreset,
  sanitizeAppLogoUrl,
} from '../constants/defaultData';
import {
  isExactWaliAccountForYear,
  makeWaliAccountYearKey,
  normalizeTahunPelajaran,
} from '../utils/semesterFilter';

const BOOTSTRAPPED_ADMIN_EMAIL = 'yuliwinarsih771@guru.sma.belajar.id';

export function toFirestoreDocId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

export function makeClassDocId(className: string): string {
  const slug = String(className || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return toFirestoreDocId(`cls_${slug || 'kelas'}`, 'cls');
}

export function makeWaliAccountDocId(className: string, tahunPelajaran?: string): string {
  const slug = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const yearSlug = normalizeTahunPelajaran(tahunPelajaran).replace(/[^a-z0-9]/g, '');
  const base = yearSlug ? `wali_${slug || 'kelas'}_${yearSlug}` : `wali_${slug || 'kelas'}`;
  return toFirestoreDocId(base, 'wali');
}

export function makeScoreDocId(studentId: string, subjectId: string): string {
  const sid = toFirestoreDocId(studentId, 'stu').slice(0, 60);
  const sub = toFirestoreDocId(subjectId, 'sub').slice(0, 60);
  return `${sid}__${sub}`;
}

function collectWaliByClassMap(
  waliAccounts: WaliKelasAccount[]
): Map<string, WaliKelasAccount> {
  const map = new Map<string, WaliKelasAccount>();
  for (const w of waliAccounts) {
    const key = clampStr(w.className, 30, '').toLowerCase();
    if (!key) continue;
    if (!map.has(key)) map.set(key, w);
  }
  return map;
}

function buildSchoolClassPayload(
  className: string,
  studentCount: number,
  wali?: WaliKelasAccount
) {
  const name = clampStr(className, 30, 'X-1');
  const waliId = wali?.id ? toFirestoreDocId(wali.id, 'wali') : '';
  const waliUsername = wali?.username ? clampStr(wali.username, 40, '').toLowerCase() : '';
  return {
    schoolId: 'school',
    name,
    ...(isValidSafeDocId(waliId) ? { waliKelasId: waliId } : {}),
    ...(isValidCredentialUsername(waliUsername) ? { waliKelasUsername: waliUsername } : {}),
    waliEmail: cleanEmail(wali?.waliEmail),
    studentCount: Math.max(0, Math.min(5000, Math.floor(studentCount))),
    updatedAt: serverTimestamp(),
  };
}

function buildWaliClassLinkPayload(wali: WaliKelasAccount, waliId: string, classId: string) {
  return {
    waliKelasId: toFirestoreDocId(waliId, 'wali'),
    classId: toFirestoreDocId(classId, 'cls'),
    className: clampStr(wali.className, 30, 'X-1'),
    waliEmail: cleanEmail(wali.waliEmail),
    fullName: clampStr(wali.fullName, 100, `Wali Kelas ${wali.className}`),
    updatedAt: serverTimestamp(),
  };
}

export function makeJoinDocId(leftId: string, rightId: string): string {
  const a = toFirestoreDocId(leftId, 'a').slice(0, 60);
  const b = toFirestoreDocId(rightId, 'b').slice(0, 60);
  return `${a}__${b}`;
}

function buildStudentSubjectLinkPayload(
  st: Student,
  subj: Subject,
  classId: string,
  allowedWaliEmails: string[],
  enrolled: boolean,
  hasScores: boolean
) {
  const sid = toFirestoreDocId(st.id, 'stu');
  const subId = toFirestoreDocId(subj.id, 'sub');
  const resolvedClassId = isValidSafeDocId(classId)
    ? classId
    : makeClassDocId(st.kelas || 'X-1');
  return {
    studentId: sid,
    subjectId: subId,
    classId: resolvedClassId,
    kelas: clampStr(st.kelas, 30, 'X-1'),
    studentName: clampStr(st.name, 120, 'SISWA'),
    subjectName: clampStr(subj.name, 120, subId),
    teacherEmail: cleanEmail(subj.teacherEmail),
    allowedWaliEmails: allowedWaliEmails.slice(0, 10),
    enrolled: Boolean(enrolled),
    hasScores: Boolean(hasScores),
    updatedAt: serverTimestamp(),
  };
}

function buildClassSubjectLinkPayload(
  classId: string,
  className: string,
  subj: Subject,
  waliEmail: string,
  enrolledStudentCount: number
) {
  const subId = toFirestoreDocId(subj.id, 'sub');
  return {
    classId: toFirestoreDocId(classId, 'cls'),
    className: clampStr(className, 30, 'X-1'),
    subjectId: subId,
    subjectName: clampStr(subj.name, 120, subId),
    subjectGroup: clampStr(subj.group, 120, PILIHAN_SUBJECT_GROUP),
    teacherEmail: cleanEmail(subj.teacherEmail),
    waliEmail: cleanEmail(waliEmail),
    enrolledStudentCount: Math.max(0, Math.min(5000, Math.floor(enrolledStudentCount))),
    updatedAt: serverTimestamp(),
  };
}

function buildAccountStudentLinkPayload(
  account: { id: string; username: string; fullName: string },
  st: Student,
  classId: string,
  filledSubjectsCount: number,
  source: 'manual' | 'import' | 'sync',
  averageFinalScore?: number
) {
  const uname = clampStr(account.username, 40, 'operator').toLowerCase();
  const resolvedClassId = isValidSafeDocId(classId)
    ? classId
    : makeClassDocId(st.kelas || 'X-1');
  const clampedAvg = clampFinalScore(averageFinalScore);
  return {
    accountId: toFirestoreDocId(account.id, 'irap'),
    accountUsername: isValidCredentialUsername(uname) ? uname : 'operator',
    accountName: clampStr(account.fullName, 100, 'Operator'),
    studentId: toFirestoreDocId(st.id, 'stu'),
    studentName: clampStr(st.name, 120, 'SISWA'),
    classId: resolvedClassId,
    kelas: clampStr(st.kelas, 30, 'X-1'),
    filledSubjectsCount: Math.max(0, Math.min(40, Math.floor(filledSubjectsCount))),
    ...(clampedAvg !== undefined ? { averageFinalScore: clampedAvg } : {}),
    source,
    updatedAt: serverTimestamp(),
  };
}

function buildWaliSubjectLinkPayload(
  wali: WaliKelasAccount,
  classId: string,
  subj: Subject
) {
  const subId = toFirestoreDocId(subj.id, 'sub');
  return {
    waliKelasId: toFirestoreDocId(wali.id, 'wali'),
    waliEmail: cleanEmail(wali.waliEmail),
    classId: toFirestoreDocId(classId, 'cls'),
    className: clampStr(wali.className, 30, 'X-1'),
    subjectId: subId,
    subjectName: clampStr(subj.name, 120, subId),
    teacherEmail: cleanEmail(subj.teacherEmail),
    updatedAt: serverTimestamp(),
  };
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const t = val.trim();
  return t ? t.slice(0, maxLen) : fallback;
}

function cleanEmail(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.trim().toLowerCase().slice(0, 120);
}

function clampScoreArray(scores: unknown): number[] {
  if (!Array.isArray(scores)) return [];
  return scores
    .filter((n): n is number => typeof n === 'number' && !Number.isNaN(n) && Number.isFinite(n))
    .map((n) => Number(Math.max(0, Math.min(100, n)).toFixed(2)))
    .slice(0, 20);
}

function clampEkstrakurikuler(list: unknown): EkstrakurikulerItem[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      name: clampStr(item.name, 120, ''),
      description: clampStr(item.description, 300, ''),
    }))
    .filter((item) => Boolean(item.name || item.description))
    .slice(0, 10);
}

function clampFinalScore(val: unknown): number | undefined {
  if (typeof val !== 'number' || Number.isNaN(val) || !Number.isFinite(val)) return undefined;
  return Number(Math.max(0, Math.min(100, val)).toFixed(2));
}

function buildSubjectScoreDocData(
  studentId: string,
  subjectId: string,
  subj: Subject,
  allowedWaliEmails: string[],
  st: Student,
  uid: string,
  classId?: string
) {
  const cleanScores = clampScoreArray(st.scores?.[subjectId]);
  const finalVal = clampFinalScore(st.finalScores?.[subjectId]);
  const compNote = clampStr(st.competencyNotes?.[subjectId], 1000, '');
  const resolvedClassId = classId && isValidSafeDocId(classId)
    ? classId
    : st.kelas
      ? makeClassDocId(st.kelas)
      : '';
  return {
    studentId,
    subjectId: toFirestoreDocId(subjectId, 'sub'),
    ...(isValidSafeDocId(resolvedClassId) ? { classId: resolvedClassId } : {}),
    teacherEmail: cleanEmail(subj.teacherEmail),
    allowedWaliEmails,
    scores: cleanScores,
    ...(finalVal !== undefined ? { finalScore: finalVal } : {}),
    ...(compNote ? { competencyNote: compNote } : {}),
    updatedByUid: uid,
    updatedAt: serverTimestamp(),
  };
}

function collectStudentSubjectKeys(st: Student): string[] {
  return Array.from(
    new Set([
      ...Object.keys(st.scores ?? {}),
      ...Object.keys(st.finalScores ?? {}),
      ...Object.keys(st.competencyNotes ?? {}),
    ])
  );
}

function buildResolvedSubjectMap(subjects: Subject[]): Map<string, Subject> {
  const map = new Map<string, Subject>();
  for (const s of resolveRaporAkhirSubjects(subjects)) {
    map.set(toFirestoreDocId(s.id, 'sub'), s);
  }
  for (const s of subjects) {
    map.set(toFirestoreDocId(s.id, 'sub'), s);
  }
  return map;
}

function getSubjectOrFallback(subjectById: Map<string, Subject>, subId: string): Subject {
  const safeId = toFirestoreDocId(subId, 'sub');
  return (
    subjectById.get(safeId) ??
    subjectById.get(subId) ?? {
      id: safeId,
      name: subId,
      group: PILIHAN_SUBJECT_GROUP,
      order: 99,
      teacherUsername: '',
      teacherEmail: '',
      teacherName: '',
      teacherNip: '',
    }
  );
}

function clampSubjectEntries(raw: unknown): InputRaporSubjectScoreEntry[] {
  if (!Array.isArray(raw)) return [];
  const list: InputRaporSubjectScoreEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const subjectId = toFirestoreDocId(clampStr(obj.subjectId, 128, ''), 'sub');
    const subjectName = clampStr(obj.subjectName, 120, '');
    if (!subjectId || !subjectName) continue;
    const finalVal = clampFinalScore(obj.finalScore);
    const competencyNote = clampStr(obj.competencyNote, 1000, '');
    list.push({
      subjectId,
      subjectName,
      ...(finalVal !== undefined ? { finalScore: finalVal } : {}),
      competencyNote,
    });
    if (list.length >= 40) break;
  }
  return list;
}

function buildInputRaporSubjectEntries(
  st: Student,
  subjects: Subject[]
): { entries: InputRaporSubjectScoreEntry[]; averageFinalScore?: number } {
  const subjectById = buildResolvedSubjectMap(subjects);
  const orderedIds: string[] = [];
  const seen = new Set<string>();

  for (const s of resolveRaporAkhirSubjects(subjects)) {
    const safeId = toFirestoreDocId(s.id, 'sub');
    if (!seen.has(safeId)) {
      seen.add(safeId);
      orderedIds.push(s.id);
    }
  }
  for (const s of subjects) {
    const safeId = toFirestoreDocId(s.id, 'sub');
    if (!seen.has(safeId)) {
      seen.add(safeId);
      orderedIds.push(s.id);
    }
  }
  for (const key of collectStudentSubjectKeys(st)) {
    const safeId = toFirestoreDocId(key, 'sub');
    if (!seen.has(safeId)) {
      seen.add(safeId);
      orderedIds.push(key);
    }
  }

  const entries: InputRaporSubjectScoreEntry[] = [];
  let sum = 0;
  let count = 0;

  for (const rawId of orderedIds) {
    const safeId = toFirestoreDocId(rawId, 'sub');
    const subj = getSubjectOrFallback(subjectById, rawId);
    const finalVal =
      clampFinalScore(st.finalScores?.[rawId]) ?? clampFinalScore(st.finalScores?.[safeId]);
    const note =
      clampStr(st.competencyNotes?.[rawId], 1000, '') ||
      clampStr(st.competencyNotes?.[safeId], 1000, '');
    if (finalVal === undefined && !note) continue;
    if (finalVal !== undefined) {
      sum += finalVal;
      count += 1;
    }
    entries.push({
      subjectId: safeId,
      subjectName: clampStr(subj.name, 120, rawId),
      ...(finalVal !== undefined ? { finalScore: finalVal } : {}),
      competencyNote: note,
    });
    if (entries.length >= 40) break;
  }

  const averageFinalScore =
    count > 0 ? Number((sum / count).toFixed(2)) : undefined;
  return { entries, averageFinalScore };
}

function collectUniqueClassNames(sources: Array<string | undefined | null>): string[] {
  const byLower = new Map<string, string>();
  for (const raw of sources) {
    const cleaned = clampStr(raw, 30, '');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!byLower.has(key)) {
      byLower.set(key, cleaned);
    }
  }
  return Array.from(byLower.values())
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 60);
}

function buildSchoolPayload(school: SchoolConfig, printOptions: PrintOptions) {
  const classes = collectUniqueClassNames([school.kelas, ...(school.classes ?? [])]);

  return {
    appName: clampStr(school.appName, 60, 'RaporSAS'),
    appLogoUrl: sanitizeAppLogoUrl(school.appLogoUrl),
    appLogoPreset: sanitizeAppLogoPreset(school.appLogoPreset),
    appLogoColor: sanitizeAppLogoColor(school.appLogoColor),
    namaSekolah: clampStr(school.namaSekolah, 120, 'SMA NEGERI'),
    alamatSekolah: clampStr(school.alamatSekolah, 200, '-'),
    kelas: clampStr(school.kelas, 30, 'X-1'),
    fase: clampStr(school.fase, 10, 'E'),
    semester: clampStr(school.semester, 10, '1'),
    tahunPelajaran: clampStr(school.tahunPelajaran, 20, '2024/2025'),
    kotaTanggal: clampStr(school.kotaTanggal, 80, '-'),
    waliKelasNama: clampStr(school.waliKelasNama, 100, '-'),
    waliKelasNip: clampStr(school.waliKelasNip, 40, ''),
    kepalaSekolahNama: clampStr(school.kepalaSekolahNama, 100, '-'),
    kepalaSekolahNip: clampStr(school.kepalaSekolahNip, 40, ''),
    kkmDefault: Math.max(0, Math.min(100, Number(school.kkmDefault) || 75)),
    classes,
    showOverallAverageRow: Boolean(printOptions.showOverallAverageRow),
    showQrSignatures: Boolean(printOptions.showQrSignatures),
    showParentSignLine: Boolean(printOptions.showParentSignLine),
    paperSize: printOptions.paperSize === 'F4' ? 'F4' : 'A4',
    reportFormat: printOptions.reportFormat === 'rapor_akhir' ? 'rapor_akhir' : 'sumatif',
    fontSize: normalizeReportFontSize(printOptions.fontSize),
    updatedAt: serverTimestamp(),
  };
}

function collectWaliEmailsByClass(
  waliAccounts: WaliKelasAccount[]
): Map<string, string[]> {
  const map = new Map<string, Set<string>>();
  for (const w of waliAccounts) {
    const email = cleanEmail(w.waliEmail);
    const cls = clampStr(w.className, 30, '').toLowerCase();
    if (!email || !cls) continue;
    if (!map.has(cls)) map.set(cls, new Set());
    map.get(cls)!.add(email);
  }
  const result = new Map<string, string[]>();
  for (const [cls, set] of map.entries()) {
    result.set(cls, Array.from(set).slice(0, 10));
  }
  return result;
}

function collectAllViewerEmails(waliAccounts: WaliKelasAccount[]): string[] {
  return Array.from(
    new Set(waliAccounts.map((w) => cleanEmail(w.waliEmail)).filter(Boolean))
  ).slice(0, 40);
}

function buildAllowedTeacherEmailsForStudent(
  enrolledSubjectIds: string[],
  subjects: Subject[]
): string[] {
  const enrolledSet = new Set(enrolledSubjectIds);
  const emails = subjects
    .filter((s) => enrolledSubjectIds.length === 0 || enrolledSet.has(s.id))
    .map((s) => cleanEmail(s.teacherEmail))
    .filter(Boolean);
  return Array.from(new Set(emails)).slice(0, 40);
}

const cachedStudentWaliEmails = new Map<string, string[]>();
const cachedClassWaliEmails = new Map<string, string[]>();

export interface OperatorAccountMeta {
  id: string;
  username: string;
  fullName: string;
}

function isValidSafeDocId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function countFilledReportSubjects(st: Student): number {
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

function buildInputRaporEntryFields(
  account: OperatorAccountMeta,
  studentId: string,
  st: Student,
  school: SchoolConfig,
  subjects: Subject[],
  source: 'manual' | 'import' | 'sync',
  uid: string
) {
  const safeAccountId = toFirestoreDocId(account.id, 'irap');
  const safeStudentId = toFirestoreDocId(studentId, 'stu');
  const rawUsername = clampStr(account.username, 40, '').toLowerCase();
  const accountUsername = isValidCredentialUsername(rawUsername) ? rawUsername : 'operator';
  const accountName = clampStr(account.fullName, 100, accountUsername);
  const { entries: subjectEntries, averageFinalScore } = buildInputRaporSubjectEntries(st, subjects);
  const enrolledSubjectIds = Array.isArray(st.enrolledSubjectIds)
    ? st.enrolledSubjectIds.map((id) => toFirestoreDocId(id, 'sub')).filter(Boolean).slice(0, 40)
    : [];
  const kokurikuler = clampStr(st.kokurikuler, 1500, '');
  const ekstrakurikuler = clampEkstrakurikuler(st.ekstrakurikuler);
  const tanggapanOrangTua = clampStr(st.tanggapanOrangTua, 500, '');

  const rawClassName = clampStr(st.kelas, 30, school.kelas || 'X-1');
  const classId = makeClassDocId(rawClassName);

  return {
    accountId: safeAccountId,
    accountUsername,
    accountName,
    studentId: safeStudentId,
    studentName: clampStr(String(st.name || '').toUpperCase(), 120, 'SISWA'),
    nis: clampStr(st.nis, 30, '-'),
    nisn: clampStr(st.nisn, 30, ''),
    kelas: rawClassName,
    classId,
    semester: clampStr(st.semester, 10, clampStr(school.semester, 10, '')),
    tahunPelajaran: clampStr(st.tahunPelajaran, 20, clampStr(school.tahunPelajaran, 20, '')),
    filledSubjectsCount: countFilledReportSubjects(st),
    ...(averageFinalScore !== undefined ? { averageFinalScore } : {}),
    ...(enrolledSubjectIds.length > 0 ? { enrolledSubjectIds } : {}),
    subjectEntries,
    ...(kokurikuler ? { kokurikuler } : {}),
    ...(ekstrakurikuler.length > 0 ? { ekstrakurikuler } : {}),
    ...(tanggapanOrangTua ? { tanggapanOrangTua } : {}),
    sakit: Math.max(0, Math.min(365, Math.floor(Number(st.attendance?.sakit) || 0))),
    izin: Math.max(0, Math.min(365, Math.floor(Number(st.attendance?.izin) || 0))),
    tanpaKeterangan: Math.max(
      0,
      Math.min(365, Math.floor(Number(st.attendance?.tanpaKeterangan) || 0))
    ),
    catatan: clampStr(st.catatan, 500, ''),
    source,
    updatedByUid: clampStr(uid, 128, 'system'),
    updatedAt: serverTimestamp(),
  };
}

function buildStudentPayload(
  st: Student,
  subjects: Subject[],
  waliMap: Map<string, string[]>,
  defaultKelas: string,
  operatorAccount?: OperatorAccountMeta,
  waliByClass?: Map<string, WaliKelasAccount>
) {
  const kelas = clampStr(st.kelas, 30, defaultKelas || 'X-1');
  const classId = makeClassDocId(kelas);
  const matchedWali = waliByClass?.get(kelas.toLowerCase());
  const rawWaliId = matchedWali?.id
    ? toFirestoreDocId(matchedWali.id, 'wali')
    : st.waliKelasId && isValidSafeDocId(st.waliKelasId)
      ? st.waliKelasId
      : '';
  const resolvedSubjectsList = Array.from(buildResolvedSubjectMap(subjects).values());
  const enrolledSubjectIds = (
    Array.isArray(st.enrolledSubjectIds) && st.enrolledSubjectIds.length > 0
      ? st.enrolledSubjectIds
      : resolvedSubjectsList.map((s) => s.id)
  )
    .map((id) => toFirestoreDocId(id, 'sub'))
    .slice(0, 40);

  const allowedTeacherEmails = buildAllowedTeacherEmailsForStudent(
    enrolledSubjectIds,
    resolvedSubjectsList
  );
  const safeStudentId = st.id ? toFirestoreDocId(st.id, 'stu') : '';
  const allowedWaliEmails =
    waliMap.get(kelas.toLowerCase()) ??
    (safeStudentId ? cachedStudentWaliEmails.get(safeStudentId) : undefined) ??
    cachedClassWaliEmails.get(kelas.toLowerCase()) ??
    [];

  const rawLastAccountId = clampStr(operatorAccount?.id ?? st.lastInputByAccountId, 128, '');
  const rawLastUsername = clampStr(
    operatorAccount?.username ?? st.lastInputByUsername,
    40,
    ''
  ).toLowerCase();

  return {
    classId,
    ...(isValidSafeDocId(rawWaliId) ? { waliKelasId: rawWaliId } : {}),
    name: clampStr(String(st.name || '').toUpperCase(), 120, 'SISWA'),
    nis: clampStr(st.nis, 30, '-'),
    nisn: clampStr(st.nisn, 30, ''),
    kelas,
    ...(st.namaSekolah ? { namaSekolah: clampStr(st.namaSekolah, 120, '') } : {}),
    ...(st.alamatSekolah ? { alamatSekolah: clampStr(st.alamatSekolah, 200, '') } : {}),
    ...(st.fase ? { fase: clampStr(st.fase, 10, '') } : {}),
    ...(st.semester ? { semester: clampStr(st.semester, 10, '') } : {}),
    ...(st.tahunPelajaran ? { tahunPelajaran: clampStr(st.tahunPelajaran, 20, '') } : {}),
    sakit: Math.max(0, Math.min(365, Math.floor(Number(st.attendance?.sakit) || 0))),
    izin: Math.max(0, Math.min(365, Math.floor(Number(st.attendance?.izin) || 0))),
    tanpaKeterangan: Math.max(
      0,
      Math.min(365, Math.floor(Number(st.attendance?.tanpaKeterangan) || 0))
    ),
    catatan: clampStr(st.catatan, 500, ''),
    ...(st.kokurikuler !== undefined ? { kokurikuler: clampStr(st.kokurikuler, 1500, '') } : {}),
    ...(Array.isArray(st.ekstrakurikuler)
      ? { ekstrakurikuler: clampEkstrakurikuler(st.ekstrakurikuler) }
      : {}),
    ...(st.tanggapanOrangTua !== undefined
      ? { tanggapanOrangTua: clampStr(st.tanggapanOrangTua, 500, '') }
      : {}),
    allowedTeacherEmails,
    allowedWaliEmails,
    enrolledSubjectIds,
    ...(isValidSafeDocId(rawLastAccountId) ? { lastInputByAccountId: rawLastAccountId } : {}),
    ...(isValidCredentialUsername(rawLastUsername)
      ? { lastInputByUsername: rawLastUsername }
      : {}),
    updatedAt: serverTimestamp(),
  };
}

type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;

async function commitInChunks(
  ops: BatchOp[],
  pathContext: string,
  options?: { chunkSize?: number; concurrency?: number }
): Promise<void> {
  if (ops.length === 0) return;
  // Firestore caps distinct exists()/get()/existsAfter() calls at 20 per multi-document WriteBatch.
  // Default chunkSize=8 keeps even dual-parent existsAfter rules safely below that limit (<=16 calls).
  const chunkSize = Math.max(1, Math.min(400, options?.chunkSize ?? 8));
  const concurrency = Math.max(1, Math.min(6, options?.concurrency ?? 1));
  const chunks: BatchOp[][] = [];
  for (let i = 0; i < ops.length; i += chunkSize) {
    chunks.push(ops.slice(i, i + chunkSize));
  }
  for (let i = 0; i < chunks.length; i += concurrency) {
    const wave = chunks.slice(i, i + concurrency);
    await Promise.all(
      wave.map(async (chunk) => {
        const batch = writeBatch(db);
        for (const op of chunk) {
          op(batch);
        }
        try {
          await batch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, pathContext);
        }
      })
    );
  }
}

export async function resolveFirebaseAuthUser(
  emailRaw: string,
  uid: string,
  displayNameRaw?: string | null
): Promise<AuthUser | null> {
  const email = cleanEmail(emailRaw);
  if (!email) return null;

  let isAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL;
  if (!isAdmin) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', toFirestoreDocId(uid, 'uid')));
      if (adminSnap.exists()) isAdmin = true;
    } catch {
      // Not an admin by UID
    }
  }
  if (!isAdmin) {
    try {
      const adminEmailSnap = await getDoc(doc(db, 'adminEmails', email));
      if (adminEmailSnap.exists()) isAdmin = true;
    } catch {
      // Not a delegated admin email
    }
  }

  if (isAdmin) {
    return {
      role: 'admin',
      username: email,
      email,
      displayName: displayNameRaw?.trim() || 'Admin / Wali Kelas',
      subjectIds: [],
      authProvider: 'firebase',
    };
  }

  // Check if assigned as Guru Mapel
  try {
    const subjSnap = await getDocs(
      query(collection(db, 'subjects'), where('teacherEmail', '==', email))
    );
    if (!subjSnap.empty) {
      const subjectIds = subjSnap.docs.map((d) => d.id);
      const firstData = subjSnap.docs[0].data();
      return {
        role: 'teacher',
        username: clampStr(firstData.teacherUsername, 40, email),
        email,
        displayName: clampStr(firstData.teacherName, 100, displayNameRaw || email),
        subjectIds,
        authProvider: 'firebase',
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'subjects');
  }

  // Check if assigned as Wali Kelas
  try {
    const waliSnap = await getDocs(
      query(collection(db, 'waliKelasAccounts'), where('waliEmail', '==', email))
    );
    if (!waliSnap.empty) {
      const managedClasses = Array.from(
        new Set(
          waliSnap.docs
            .map((d) => clampStr(d.data().className, 30, ''))
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b));
      const firstData = waliSnap.docs[0].data();
      return {
        role: 'walikelas',
        username: clampStr(firstData.username, 40, email),
        email,
        displayName: clampStr(
          firstData.fullName,
          100,
          displayNameRaw || `Wali Kelas ${managedClasses.join(', ')}`
        ),
        nip: clampStr(firstData.nip, 40, ''),
        managedClasses,
        subjectIds: [],
        authProvider: 'firebase',
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'waliKelasAccounts');
  }

  // Check if assigned as personal Input Data Rapor Jadi operator
  if (EMAIL_ID_REGEX.test(email)) {
    try {
      const accessSnap = await getDoc(doc(db, 'inputRaporAccess', email));
      if (accessSnap.exists()) {
        const accessData = accessSnap.data() as Record<string, unknown>;
        const accountId = clampStr(accessData.accountId, 128, '');
        let active = true;
        let resolvedUsername = clampStr(accessData.username, 40, email);
        let resolvedFullName = clampStr(accessData.fullName, 100, displayNameRaw || email);
        let resolvedAccountStatus: PersonalAccountStatus | undefined;
        let resolvedWaliClassName = '';

        if (isValidSafeDocId(accountId)) {
          try {
            const accountSnap = await getDoc(doc(db, 'inputRaporAccounts', accountId));
            if (accountSnap.exists()) {
              const accData = accountSnap.data() as Record<string, unknown>;
              active = accData.active !== false;
              resolvedUsername = clampStr(accData.username, 40, resolvedUsername);
              resolvedFullName = clampStr(accData.fullName, 100, resolvedFullName);
              resolvedAccountStatus = normalizePersonalAccountStatus(accData.accountStatus);
              resolvedWaliClassName =
                resolvedAccountStatus === 'walikelas' ? clampStr(accData.waliClassName, 30, '') : '';
            } else {
              active = false;
            }
          } catch {
            // Retain access doc info if account lookup hits transient network issue
          }
        }

        if (!active) {
          throw new Error('Akun Input Data Rapor Jadi ini sedang dinonaktifkan oleh Admin.');
        }

        if (resolvedAccountStatus === 'admin') {
          return {
            role: 'admin',
            username: resolvedUsername,
            email,
            ...(isValidSafeDocId(accountId) ? { accountId } : {}),
            accountStatus: 'admin',
            displayName: resolvedFullName,
            subjectIds: [],
            authProvider: 'firebase',
          };
        }

        return {
          role: 'input_rapor',
          username: resolvedUsername,
          email,
          ...(isValidSafeDocId(accountId) ? { accountId } : {}),
          ...(resolvedAccountStatus ? { accountStatus: resolvedAccountStatus } : {}),
          ...(resolvedWaliClassName ? { waliClassName: resolvedWaliClassName } : {}),
          displayName: resolvedFullName,
          subjectIds: [],
          authProvider: 'firebase',
        };
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('dinonaktifkan')) {
        throw err;
      }
      // Not registered as input_rapor operator
    }
  }

  return null;
}

export async function ensureFirestoreSeeded(seedDb: SasDatabase): Promise<boolean> {
  const settingsRef = doc(db, 'settings', 'school');
  try {
    const existing = await getDoc(settingsRef);
    if (existing.exists()) {
      return false;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/school');
  }

  const normalizedSeed: SasDatabase =
    seedDb.waliKelasAccounts && seedDb.waliKelasAccounts.length > 0
      ? seedDb
      : {
          ...seedDb,
          waliKelasAccounts: (seedDb.school.classes ?? [seedDb.school.kelas])
            .filter(Boolean)
            .map((cls) => {
              const slug = cls.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
              const isDefault =
                cls.trim().toLowerCase() === (seedDb.school.kelas || '').trim().toLowerCase();
              return {
                id: `wali_${slug || 'kelas'}`,
                className: cls.trim(),
                username: `wali_${slug || 'kelas'}`,
                waliEmail: '',
                fullName: isDefault ? seedDb.school.waliKelasNama : `Wali Kelas ${cls.trim()}`,
                nip: isDefault ? seedDb.school.waliKelasNip : '',
                hasPassword: false,
              };
            }),
        };

  await writeEntireDatabaseToFirestore(normalizedSeed);
  return true;
}

export async function writeEntireDatabaseToFirestore(sourceDb: SasDatabase): Promise<void> {
  const uid = auth.currentUser?.uid || 'system';
  const waliAccounts = sourceDb.waliKelasAccounts ?? [];
  const waliMap = collectWaliEmailsByClass(waliAccounts);
  const waliByClass = collectWaliByClassMap(waliAccounts);
  const allowedViewerEmails = collectAllViewerEmails(waliAccounts);

  const normalizedSubjects: Subject[] = sourceDb.subjects.map((s, idx) => ({
    ...s,
    id: toFirestoreDocId(s.id, `sub_${idx + 1}`),
    teacherEmail: cleanEmail(s.teacherEmail),
  }));
  const subjectById = buildResolvedSubjectMap(normalizedSubjects);

  const studentCountsByClass = new Map<string, number>();
  const allClassNames = new Set<string>();
  for (const cls of [sourceDb.school.kelas, ...(sourceDb.school.classes ?? [])]) {
    const clean = clampStr(cls, 30, '');
    if (clean) allClassNames.add(clean);
  }
  for (const wali of waliAccounts) {
    const clean = clampStr(wali.className, 30, '');
    if (clean) allClassNames.add(clean);
  }
  for (const st of sourceDb.students) {
    const clean = clampStr(st.kelas, 30, sourceDb.school.kelas || 'X-1');
    if (clean) {
      allClassNames.add(clean);
      const key = clean.toLowerCase();
      studentCountsByClass.set(key, (studentCountsByClass.get(key) ?? 0) + 1);
    }
  }

  const ops: BatchOp[] = [];

  ops.push((batch) => {
    batch.set(
      doc(db, 'settings', 'school'),
      buildSchoolPayload(
        {
          ...sourceDb.school,
          classes: Array.from(allClassNames).sort((a, b) => a.localeCompare(b)),
        },
        sourceDb.printOptions
      )
    );
  });

  // 1 School -> Many Classes
  for (const className of allClassNames) {
    const classId = makeClassDocId(className);
    const matchedWali = waliByClass.get(className.toLowerCase());
    const count = studentCountsByClass.get(className.toLowerCase()) ?? 0;
    ops.push((batch) => {
      batch.set(doc(db, 'classes', classId), buildSchoolClassPayload(className, count, matchedWali));
    });
  }

  // 1 School -> Many Subjects
  for (const subj of normalizedSubjects) {
    ops.push((batch) => {
      batch.set(doc(db, 'subjects', subj.id), {
        schoolId: 'school',
        name: clampStr(subj.name, 120, 'Mata Pelajaran'),
        group: clampStr(subj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: Math.max(0, Math.min(500, Number(subj.order) || 1)),
        teacherUsername: clampStr(subj.teacherUsername, 40, `guru_${subj.id}`).toLowerCase(),
        teacherEmail: cleanEmail(subj.teacherEmail),
        teacherName: clampStr(subj.teacherName, 100, ''),
        teacherNip: clampStr(subj.teacherNip, 40, ''),
        hasPassword: Boolean(subj.hasPassword),
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      });
    });
  }

  // 1 School -> Many Wali Kelas Accounts -> Many Class Links
  for (const wali of waliAccounts) {
    const waliId = toFirestoreDocId(wali.id || `wali_${wali.className}`, 'wali');
    const cleanClass = clampStr(wali.className, 30, sourceDb.school.kelas);
    const classId = makeClassDocId(cleanClass);
    ops.push((batch) => {
      batch.set(doc(db, 'waliKelasAccounts', waliId), {
        schoolId: 'school',
        classId,
        className: cleanClass,
        username: clampStr(wali.username, 40, waliId).toLowerCase(),
        waliEmail: cleanEmail(wali.waliEmail),
        fullName: clampStr(wali.fullName, 100, `Wali Kelas ${cleanClass}`),
        nip: clampStr(wali.nip, 40, ''),
        hasPassword: Boolean(wali.hasPassword),
        updatedAt: serverTimestamp(),
      });
    });
    ops.push((batch) => {
      batch.set(
        doc(db, 'waliKelasAccounts', waliId, 'classLinks', classId),
        buildWaliClassLinkPayload({ ...wali, className: cleanClass }, waliId, classId)
      );
    });
  }

  // 1 School -> Many Input Rapor Accounts
  for (const acc of sourceDb.inputRaporAccounts ?? []) {
    const accId = toFirestoreDocId(acc.id || `irap_${acc.username}`, 'irap');
    const uname = clampStr(acc.username, 40, accId).toLowerCase();
    if (!isValidCredentialUsername(uname)) continue;
    const nextEmail = cleanEmail(acc.email);
    const fullName = clampStr(acc.fullName, 100, uname);
    const note = clampStr(acc.note, 160, '');
    const accountStatus = normalizePersonalAccountStatus(acc.accountStatus);
    const waliClassName = accountStatus === 'walikelas' ? clampStr(acc.waliClassName, 30, '') : '';
    const active = acc.active !== false;
    ops.push((batch) =>
      batch.set(doc(db, 'inputRaporAccounts', accId), {
        schoolId: 'school',
        username: uname,
        email: nextEmail,
        fullName,
        ...(note ? { note } : {}),
        ...(accountStatus ? { accountStatus } : {}),
        ...(waliClassName ? { waliClassName } : {}),
        active,
        hasPassword: Boolean(acc.hasPassword),
        updatedAt: serverTimestamp(),
      })
    );
    if (active && nextEmail && EMAIL_ID_REGEX.test(nextEmail)) {
      ops.push((batch) =>
        batch.set(doc(db, 'inputRaporAccess', nextEmail), {
          email: nextEmail,
          accountId: accId,
          username: uname,
          fullName,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // 1 Class -> Many Students -> Many Subject Records (+ legacy subjectScores mirror)
  for (const st of sourceDb.students) {
    const studentId = toFirestoreDocId(st.id, 'stu');
    const studentPayload = buildStudentPayload(
      { ...st, id: studentId },
      normalizedSubjects,
      waliMap,
      sourceDb.school.kelas,
      undefined,
      waliByClass
    );
    ops.push((batch) => {
      batch.set(doc(db, 'students', studentId), studentPayload);
    });

    for (const rawSubId of collectStudentSubjectKeys(st)) {
      const subjectId = toFirestoreDocId(rawSubId, 'sub');
      const subj = getSubjectOrFallback(subjectById, rawSubId);
      const docData = buildSubjectScoreDocData(
        studentId,
        rawSubId,
        subj,
        studentPayload.allowedWaliEmails,
        st,
        uid,
        studentPayload.classId
      );
      if (docData.scores.length === 0 && docData.finalScore === undefined && !docData.competencyNote) {
        continue;
      }
      const scoreId = makeScoreDocId(studentId, subjectId);
      ops.push((batch) => {
        batch.set(doc(db, 'students', studentId, 'subjectRecords', subjectId), docData);
      });
      ops.push((batch) => {
        batch.set(doc(db, 'subjectScores', scoreId), docData);
      });
    }
  }

  await commitInChunks(ops, 'settings/school');
}

function parseSchoolDoc(data: Record<string, unknown> | undefined, fallback: SasDatabase): {
  school: SchoolConfig;
  printOptions: PrintOptions;
} {
  if (!data) {
    return { school: fallback.school, printOptions: fallback.printOptions };
  }
  return {
    school: {
      appName: clampStr(data.appName, 60, fallback.school.appName || 'RaporSAS'),
      appLogoUrl: sanitizeAppLogoUrl(typeof data.appLogoUrl === 'string' ? data.appLogoUrl : ''),
      appLogoPreset: sanitizeAppLogoPreset(
        typeof data.appLogoPreset === 'string' ? data.appLogoPreset : fallback.school.appLogoPreset
      ),
      appLogoColor: sanitizeAppLogoColor(
        typeof data.appLogoColor === 'string' ? data.appLogoColor : fallback.school.appLogoColor
      ),
      namaSekolah: clampStr(data.namaSekolah, 120, fallback.school.namaSekolah),
      alamatSekolah: clampStr(data.alamatSekolah, 200, fallback.school.alamatSekolah),
      kelas: clampStr(data.kelas, 30, fallback.school.kelas),
      fase: clampStr(data.fase, 10, fallback.school.fase),
      semester: clampStr(data.semester, 10, fallback.school.semester),
      tahunPelajaran: clampStr(data.tahunPelajaran, 20, fallback.school.tahunPelajaran),
      kotaTanggal: clampStr(data.kotaTanggal, 80, fallback.school.kotaTanggal),
      waliKelasNama: clampStr(data.waliKelasNama, 100, fallback.school.waliKelasNama),
      waliKelasNip: clampStr(data.waliKelasNip, 40, ''),
      kepalaSekolahNama: clampStr(data.kepalaSekolahNama, 100, fallback.school.kepalaSekolahNama),
      kepalaSekolahNip: clampStr(data.kepalaSekolahNip, 40, ''),
      kkmDefault: Math.max(0, Math.min(100, Number(data.kkmDefault) || 75)),
      classes: Array.isArray(data.classes)
        ? data.classes.map(String).filter(Boolean)
        : [clampStr(data.kelas, 30, fallback.school.kelas)],
    },
    printOptions: {
      showOverallAverageRow: Boolean(data.showOverallAverageRow),
      showQrSignatures: data.showQrSignatures !== false,
      showParentSignLine:
        typeof data.showParentSignLine === 'boolean'
          ? data.showParentSignLine
          : fallback.printOptions.showParentSignLine,
      paperSize: data.paperSize === 'F4' ? 'F4' : 'A4',
      reportFormat:
        data.reportFormat === 'sumatif' || data.reportFormat === 'rapor_akhir'
          ? data.reportFormat
          : fallback.printOptions.reportFormat,
      fontSize:
        typeof data.fontSize === 'number'
          ? normalizeReportFontSize(data.fontSize)
          : (fallback.printOptions.fontSize ?? DEFAULT_REPORT_FONT_SIZE),
    },
  };
}

function parseClassDoc(id: string, data: Record<string, unknown>): SchoolClass {
  let updatedAtIso: string | undefined;
  const rawUpdatedAt = data.updatedAt as { toDate?: () => Date } | string | undefined;
  if (rawUpdatedAt && typeof rawUpdatedAt === 'object' && typeof rawUpdatedAt.toDate === 'function') {
    updatedAtIso = rawUpdatedAt.toDate().toISOString();
  } else if (typeof rawUpdatedAt === 'string' && rawUpdatedAt.trim()) {
    updatedAtIso = rawUpdatedAt.trim();
  }
  const waliKelasId = clampStr(data.waliKelasId, 128, '');
  const waliKelasUsername = clampStr(data.waliKelasUsername, 40, '');
  return {
    id,
    schoolId: clampStr(data.schoolId, 128, 'school'),
    name: clampStr(data.name, 30, id),
    ...(waliKelasId ? { waliKelasId } : {}),
    ...(waliKelasUsername ? { waliKelasUsername } : {}),
    waliEmail: cleanEmail(data.waliEmail),
    studentCount: Math.max(0, Number(data.studentCount) || 0),
    ...(updatedAtIso ? { updatedAt: updatedAtIso } : {}),
  };
}

function parseSubjectDoc(id: string, data: Record<string, unknown>): Subject {
  const schoolId = clampStr(data.schoolId, 128, '');
  return {
    id,
    ...(schoolId ? { schoolId } : {}),
    name: clampStr(data.name, 120, 'Mata Pelajaran'),
    group: clampStr(data.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
    order: Number(data.order) || 1,
    teacherUsername: clampStr(data.teacherUsername, 40, `guru_${id}`),
    teacherEmail: cleanEmail(data.teacherEmail),
    teacherName: clampStr(data.teacherName, 100, ''),
    teacherNip: clampStr(data.teacherNip, 40, ''),
    hasPassword: Boolean(data.hasPassword),
  };
}

function parseWaliDoc(id: string, data: Record<string, unknown>): WaliKelasAccount {
  const schoolId = clampStr(data.schoolId, 128, '');
  const classId = clampStr(data.classId, 128, '');
  const tahunPelajaran = normalizeTahunPelajaran(clampStr(data.tahunPelajaran, 20, ''));
  return {
    id,
    ...(schoolId ? { schoolId } : {}),
    ...(classId ? { classId } : {}),
    className: clampStr(data.className, 30, ''),
    ...(tahunPelajaran ? { tahunPelajaran } : {}),
    username: clampStr(data.username, 40, id),
    waliEmail: cleanEmail(data.waliEmail),
    fullName: clampStr(data.fullName, 100, ''),
    nip: clampStr(data.nip, 40, ''),
    hasPassword: Boolean(data.hasPassword),
  };
}

function parseInputRaporAccountDoc(id: string, data: Record<string, unknown>): InputRaporAccount {
  const schoolId = clampStr(data.schoolId, 128, '');
  const accountStatus = normalizePersonalAccountStatus(data.accountStatus);
  const waliClassName = accountStatus === 'walikelas' ? clampStr(data.waliClassName, 30, '') : '';
  return {
    id,
    ...(schoolId ? { schoolId } : {}),
    username: clampStr(data.username, 40, id).toLowerCase(),
    email: cleanEmail(data.email),
    fullName: clampStr(data.fullName, 100, ''),
    note: clampStr(data.note, 160, ''),
    ...(accountStatus ? { accountStatus } : {}),
    ...(waliClassName ? { waliClassName } : {}),
    active: data.active !== false,
    hasPassword: Boolean(data.hasPassword),
  };
}

function parseInputRaporEntryDoc(id: string, data: Record<string, unknown>): InputRaporEntry | null {
  const accountId = clampStr(data.accountId, 128, '');
  const studentId = clampStr(data.studentId, 128, '');
  if (!accountId || !studentId) return null;
  let updatedAtIso: string | undefined;
  const rawUpdatedAt = data.updatedAt as { toDate?: () => Date } | string | undefined;
  if (rawUpdatedAt && typeof rawUpdatedAt === 'object' && typeof rawUpdatedAt.toDate === 'function') {
    updatedAtIso = rawUpdatedAt.toDate().toISOString();
  } else if (typeof rawUpdatedAt === 'string' && rawUpdatedAt.trim()) {
    updatedAtIso = rawUpdatedAt.trim();
  }
  const sourceRaw = clampStr(data.source, 20, 'manual');
  const source: InputRaporEntry['source'] =
    sourceRaw === 'import' || sourceRaw === 'sync' ? sourceRaw : 'manual';
  const subjectEntries = clampSubjectEntries(data.subjectEntries);
  const averageFinalScore = clampFinalScore(data.averageFinalScore);
  const enrolledSubjectIds = Array.isArray(data.enrolledSubjectIds)
    ? data.enrolledSubjectIds.map((v) => clampStr(v, 128, '')).filter(Boolean).slice(0, 40)
    : undefined;
  const kokurikuler = clampStr(data.kokurikuler, 1500, '');
  const ekstrakurikuler = clampEkstrakurikuler(data.ekstrakurikuler);
  const tanggapanOrangTua = clampStr(data.tanggapanOrangTua, 500, '');
  const classId = clampStr(data.classId, 128, '');

  return {
    id,
    accountId,
    accountUsername: clampStr(data.accountUsername, 40, ''),
    accountName: clampStr(data.accountName, 100, ''),
    studentId,
    studentName: clampStr(data.studentName, 120, 'SISWA'),
    nis: clampStr(data.nis, 30, '-'),
    ...(data.nisn ? { nisn: clampStr(data.nisn, 30, '') } : {}),
    kelas: clampStr(data.kelas, 30, ''),
    ...(classId ? { classId } : {}),
    ...(data.semester ? { semester: clampStr(data.semester, 10, '') } : {}),
    ...(data.tahunPelajaran ? { tahunPelajaran: clampStr(data.tahunPelajaran, 20, '') } : {}),
    filledSubjectsCount: Math.max(0, Number(data.filledSubjectsCount) || 0),
    ...(averageFinalScore !== undefined ? { averageFinalScore } : {}),
    ...(enrolledSubjectIds && enrolledSubjectIds.length > 0 ? { enrolledSubjectIds } : {}),
    ...(subjectEntries.length > 0 ? { subjectEntries } : {}),
    ...(kokurikuler ? { kokurikuler } : {}),
    ...(ekstrakurikuler.length > 0 ? { ekstrakurikuler } : {}),
    ...(tanggapanOrangTua ? { tanggapanOrangTua } : {}),
    sakit: Math.max(0, Number(data.sakit) || 0),
    izin: Math.max(0, Number(data.izin) || 0),
    tanpaKeterangan: Math.max(0, Number(data.tanpaKeterangan) || 0),
    catatan: clampStr(data.catatan, 500, ''),
    source,
    ...(updatedAtIso ? { updatedAt: updatedAtIso } : {}),
  };
}

function hydrateStudentsFromInputRaporEntries(
  students: Student[],
  entries: InputRaporEntry[],
  studentUpdatedMsById?: Map<string, number>
): Student[] {
  if (entries.length === 0) return students;
  // Entries are expected sorted newest-first; keep newest entry per studentId
  const entryByStudentId = new Map<string, InputRaporEntry>();
  for (const entry of entries) {
    const existing = entryByStudentId.get(entry.studentId);
    if (!existing || (entry.updatedAt ?? '') >= (existing.updatedAt ?? '')) {
      entryByStudentId.set(entry.studentId, entry);
    }
  }

  const seenStudentIds = new Set<string>();
  const hydrated = students.map((st) => {
    seenStudentIds.add(st.id);
    const entry = entryByStudentId.get(st.id);
    if (!entry) return st;

    const entryUpdatedMs = entry.updatedAt ? Date.parse(entry.updatedAt) || 0 : 0;
    const studentUpdatedMs = studentUpdatedMsById?.get(st.id) ?? 0;
    const preferEntry =
      Boolean(studentUpdatedMsById) && entryUpdatedMs > 0 && entryUpdatedMs >= studentUpdatedMs;

    let nextFinalScores: Record<string, number> | undefined = st.finalScores
      ? { ...st.finalScores }
      : undefined;
    let nextNotes: Record<string, string> | undefined = st.competencyNotes
      ? { ...st.competencyNotes }
      : undefined;
    let changed = false;

    for (const subEntry of entry.subjectEntries ?? []) {
      const currentScore = nextFinalScores?.[subEntry.subjectId];
      const missingScore = currentScore === undefined || !Number.isFinite(currentScore);
      if (subEntry.finalScore !== undefined && (missingScore || (preferEntry && currentScore !== subEntry.finalScore))) {
        if (!nextFinalScores) nextFinalScores = {};
        nextFinalScores[subEntry.subjectId] = subEntry.finalScore;
        changed = true;
      }
      const currentNote = nextNotes?.[subEntry.subjectId] ?? '';
      if (subEntry.competencyNote && (!currentNote || (preferEntry && currentNote !== subEntry.competencyNote))) {
        if (!nextNotes) nextNotes = {};
        nextNotes[subEntry.subjectId] = subEntry.competencyNote;
        changed = true;
      }
    }

    const stuAttZero =
      (st.attendance?.sakit ?? 0) === 0 &&
      (st.attendance?.izin ?? 0) === 0 &&
      (st.attendance?.tanpaKeterangan ?? 0) === 0;
    const entryHasAtt = entry.sakit > 0 || entry.izin > 0 || entry.tanpaKeterangan > 0;
    const attDiff =
      (st.attendance?.sakit ?? 0) !== entry.sakit ||
      (st.attendance?.izin ?? 0) !== entry.izin ||
      (st.attendance?.tanpaKeterangan ?? 0) !== entry.tanpaKeterangan;
    const nextAttendance =
      (stuAttZero && entryHasAtt) || (preferEntry && entryHasAtt && attDiff)
        ? { sakit: entry.sakit, izin: entry.izin, tanpaKeterangan: entry.tanpaKeterangan }
        : st.attendance;
    if (nextAttendance !== st.attendance) changed = true;

    const nextCatatan =
      entry.catatan?.trim() && (!st.catatan?.trim() || (preferEntry && st.catatan !== entry.catatan))
        ? entry.catatan
        : st.catatan;
    if (nextCatatan !== st.catatan) changed = true;

    const nextKokurikuler =
      entry.kokurikuler?.trim() &&
      (!st.kokurikuler?.trim() || (preferEntry && st.kokurikuler !== entry.kokurikuler))
        ? entry.kokurikuler
        : st.kokurikuler;
    if (nextKokurikuler !== st.kokurikuler) changed = true;

    const nextEkskul =
      entry.ekstrakurikuler?.length &&
      (!st.ekstrakurikuler || st.ekstrakurikuler.length === 0 || preferEntry)
        ? entry.ekstrakurikuler
        : st.ekstrakurikuler;
    if (nextEkskul !== st.ekstrakurikuler) changed = true;

    const nextTanggapan =
      entry.tanggapanOrangTua?.trim() &&
      (!st.tanggapanOrangTua?.trim() || (preferEntry && st.tanggapanOrangTua !== entry.tanggapanOrangTua))
        ? entry.tanggapanOrangTua
        : st.tanggapanOrangTua;
    if (nextTanggapan !== st.tanggapanOrangTua) changed = true;

    const nextSemester =
      entry.semester && (!st.semester || (preferEntry && st.semester !== entry.semester))
        ? entry.semester
        : st.semester;
    if (nextSemester !== st.semester) changed = true;

    const nextTahun =
      entry.tahunPelajaran &&
      (!st.tahunPelajaran || (preferEntry && st.tahunPelajaran !== entry.tahunPelajaran))
        ? entry.tahunPelajaran
        : st.tahunPelajaran;
    if (nextTahun !== st.tahunPelajaran) changed = true;

    const mergedEnrolledSet = new Set(st.enrolledSubjectIds);
    for (const sid of entry.enrolledSubjectIds ?? []) mergedEnrolledSet.add(sid);
    for (const subEntry of entry.subjectEntries ?? []) mergedEnrolledSet.add(subEntry.subjectId);
    const nextEnrolled =
      st.enrolledSubjectIds.length === 0 && entry.enrolledSubjectIds?.length
        ? entry.enrolledSubjectIds
        : mergedEnrolledSet.size > st.enrolledSubjectIds.length
          ? Array.from(mergedEnrolledSet).slice(0, 40)
          : st.enrolledSubjectIds;
    if (nextEnrolled !== st.enrolledSubjectIds) changed = true;

    const nextName =
      entry.studentName && (!st.name?.trim() || (preferEntry && st.name !== entry.studentName))
        ? entry.studentName
        : st.name;
    const nextNis =
      entry.nis && entry.nis !== '-' && (!st.nis || st.nis === '-' || (preferEntry && st.nis !== entry.nis))
        ? entry.nis
        : st.nis;
    const nextNisn =
      entry.nisn && (!st.nisn || (preferEntry && st.nisn !== entry.nisn))
        ? entry.nisn
        : st.nisn;
    const nextKelas =
      entry.kelas && (!st.kelas || (preferEntry && st.kelas !== entry.kelas))
        ? entry.kelas
        : st.kelas;
    if (
      nextName !== st.name ||
      nextNis !== st.nis ||
      nextNisn !== st.nisn ||
      nextKelas !== st.kelas
    ) {
      changed = true;
    }

    const nextLastAccId = preferEntry
      ? entry.accountId || st.lastInputByAccountId
      : st.lastInputByAccountId || entry.accountId;
    const nextLastUsername = preferEntry
      ? entry.accountUsername || st.lastInputByUsername
      : st.lastInputByUsername || entry.accountUsername;
    if (nextLastAccId !== st.lastInputByAccountId || nextLastUsername !== st.lastInputByUsername) {
      changed = true;
    }

    const nextClassId =
      (nextKelas ? makeClassDocId(nextKelas) : undefined) || st.classId || entry.classId;
    if (nextClassId !== st.classId) changed = true;

    if (!changed) return st;
    return {
      ...st,
      name: nextName,
      nis: nextNis,
      nisn: nextNisn,
      kelas: nextKelas,
      ...(nextClassId ? { classId: nextClassId } : {}),
      ...(nextFinalScores ? { finalScores: nextFinalScores } : {}),
      ...(nextNotes ? { competencyNotes: nextNotes } : {}),
      ...(nextSemester ? { semester: nextSemester } : {}),
      ...(nextTahun ? { tahunPelajaran: nextTahun } : {}),
      enrolledSubjectIds: nextEnrolled,
      attendance: nextAttendance,
      catatan: nextCatatan,
      ...(nextKokurikuler ? { kokurikuler: nextKokurikuler } : {}),
      ...(nextEkskul && nextEkskul.length > 0 ? { ekstrakurikuler: nextEkskul } : {}),
      ...(nextTanggapan ? { tanggapanOrangTua: nextTanggapan } : {}),
      ...(nextLastAccId ? { lastInputByAccountId: nextLastAccId } : {}),
      ...(nextLastUsername ? { lastInputByUsername: nextLastUsername } : {}),
    };
  });

  // Synthesize Student records for any raporEntries whose parent student doc is missing
  // so personal inputs always remain visible & printable in Pratinjau & Cetak.
  const recovered: Student[] = [];
  for (const [stuId, entry] of entryByStudentId.entries()) {
    if (seenStudentIds.has(stuId)) continue;
    const finalScores: Record<string, number> = {};
    const competencyNotes: Record<string, string> = {};
    for (const subEntry of entry.subjectEntries ?? []) {
      if (subEntry.finalScore !== undefined && Number.isFinite(subEntry.finalScore)) {
        finalScores[subEntry.subjectId] = subEntry.finalScore;
      }
      if (subEntry.competencyNote) {
        competencyNotes[subEntry.subjectId] = subEntry.competencyNote;
      }
    }
    recovered.push({
      id: stuId,
      classId: entry.classId || (entry.kelas ? makeClassDocId(entry.kelas) : undefined),
      name: entry.studentName,
      nis: entry.nis || '-',
      nisn: entry.nisn || '',
      kelas: entry.kelas || 'X-1',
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
        sakit: entry.sakit,
        izin: entry.izin,
        tanpaKeterangan: entry.tanpaKeterangan,
      },
      catatan: entry.catatan || '',
      ...(entry.kokurikuler ? { kokurikuler: entry.kokurikuler } : {}),
      ...(entry.ekstrakurikuler && entry.ekstrakurikuler.length > 0
        ? { ekstrakurikuler: entry.ekstrakurikuler }
        : {}),
      ...(entry.tanggapanOrangTua ? { tanggapanOrangTua: entry.tanggapanOrangTua } : {}),
      lastInputByAccountId: entry.accountId,
      lastInputByUsername: entry.accountUsername,
    });
  }

  if (recovered.length === 0) return hydrated;
  return [...hydrated, ...recovered].sort((a, b) => a.name.localeCompare(b.name));
}

interface StudentSubjectDataMaps {
  scores: Map<string, Record<string, number[]>>;
  finalScores: Map<string, Record<string, number>>;
  competencyNotes: Map<string, Record<string, string>>;
}

function getDocUpdatedAtMs(data: Record<string, unknown>): number {
  const raw = data.updatedAt as { toMillis?: () => number; toDate?: () => Date } | string | undefined;
  if (raw && typeof raw === 'object') {
    if (typeof raw.toMillis === 'function') return raw.toMillis();
    if (typeof raw.toDate === 'function') return raw.toDate().getTime();
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

function parseStudentDoc(
  id: string,
  data: Record<string, unknown>,
  subjectMaps: StudentSubjectDataMaps
): Student {
  const finalScores = subjectMaps.finalScores.get(id);
  const competencyNotes = subjectMaps.competencyNotes.get(id);
  const ekstrakurikuler = clampEkstrakurikuler(data.ekstrakurikuler);
  const kelas = clampStr(data.kelas, 30, '');
  if (Array.isArray(data.allowedWaliEmails)) {
    const waliEmails = data.allowedWaliEmails.map((e) => cleanEmail(e)).filter(Boolean).slice(0, 10);
    cachedStudentWaliEmails.set(id, waliEmails);
    if (kelas && waliEmails.length > 0) {
      cachedClassWaliEmails.set(kelas.toLowerCase(), waliEmails);
    }
  }
  const classId = clampStr(data.classId, 128, '') || (kelas ? makeClassDocId(kelas) : '');
  const waliKelasId = clampStr(data.waliKelasId, 128, '');
  const lastInputByAccountId = clampStr(data.lastInputByAccountId, 128, '');
  const lastInputByUsername = clampStr(data.lastInputByUsername, 40, '');
  return {
    id,
    ...(classId ? { classId } : {}),
    ...(waliKelasId ? { waliKelasId } : {}),
    name: clampStr(data.name, 120, 'SISWA'),
    nis: clampStr(data.nis, 30, '-'),
    nisn: clampStr(data.nisn, 30, ''),
    kelas,
    ...(data.namaSekolah ? { namaSekolah: clampStr(data.namaSekolah, 120, '') } : {}),
    ...(data.alamatSekolah ? { alamatSekolah: clampStr(data.alamatSekolah, 200, '') } : {}),
    ...(data.fase ? { fase: clampStr(data.fase, 10, '') } : {}),
    ...(data.semester ? { semester: clampStr(data.semester, 10, '') } : {}),
    ...(data.tahunPelajaran ? { tahunPelajaran: clampStr(data.tahunPelajaran, 20, '') } : {}),
    enrolledSubjectIds: Array.isArray(data.enrolledSubjectIds)
      ? data.enrolledSubjectIds.map(String)
      : [],
    scores: subjectMaps.scores.get(id) ?? {},
    ...(finalScores && Object.keys(finalScores).length > 0 ? { finalScores } : {}),
    ...(competencyNotes && Object.keys(competencyNotes).length > 0 ? { competencyNotes } : {}),
    attendance: {
      sakit: Math.max(0, Number(data.sakit) || 0),
      izin: Math.max(0, Number(data.izin) || 0),
      tanpaKeterangan: Math.max(0, Number(data.tanpaKeterangan) || 0),
    },
    catatan: clampStr(data.catatan, 500, ''),
    ...(typeof data.kokurikuler === 'string' && data.kokurikuler.trim()
      ? { kokurikuler: clampStr(data.kokurikuler, 1500, '') }
      : {}),
    ...(ekstrakurikuler.length > 0 ? { ekstrakurikuler } : {}),
    ...(typeof data.tanggapanOrangTua === 'string' && data.tanggapanOrangTua.trim()
      ? { tanggapanOrangTua: clampStr(data.tanggapanOrangTua, 500, '') }
      : {}),
    ...(lastInputByAccountId ? { lastInputByAccountId } : {}),
    ...(lastInputByUsername ? { lastInputByUsername } : {}),
  };
}

function buildScoresByStudentMap(
  legacyDocs: Array<{ data: () => Record<string, unknown> }>,
  nestedSubjectRecordDocs: Array<{ data: () => Record<string, unknown> }> = []
): StudentSubjectDataMaps {
  const scores = new Map<string, Record<string, number[]>>();
  const finalScores = new Map<string, Record<string, number>>();
  const competencyNotes = new Map<string, Record<string, string>>();
  const latestTsByKey = new Map<string, number>();

  const applyDoc = (data: Record<string, unknown>, isNestedCanonical: boolean) => {
    const studentId = clampStr(data.studentId, 128, '');
    const subjectId = clampStr(data.subjectId, 128, '');
    if (!studentId || !subjectId) return;
    const key = `${studentId}__${subjectId}`;
    const ts = getDocUpdatedAtMs(data);
    const prevTs = latestTsByKey.get(key) ?? -1;

    const cleanArr = clampScoreArray(data.scores);
    const finalVal = clampFinalScore(data.finalScore);
    const compNote = clampStr(data.competencyNote, 1000, '');

    if (prevTs < 0 || ts > prevTs || (ts === prevTs && isNestedCanonical)) {
      latestTsByKey.set(key, Math.max(prevTs, ts));
      if (!scores.has(studentId)) scores.set(studentId, {});
      const prevArr = scores.get(studentId)![subjectId] ?? [];
      scores.get(studentId)![subjectId] = cleanArr.length > 0 ? cleanArr : prevArr;

      if (finalVal !== undefined) {
        if (!finalScores.has(studentId)) finalScores.set(studentId, {});
        finalScores.get(studentId)![subjectId] = finalVal;
      }
      if (compNote) {
        if (!competencyNotes.has(studentId)) competencyNotes.set(studentId, {});
        competencyNotes.get(studentId)![subjectId] = compNote;
      }
    } else {
      // Fill missing fields from the older record without overwriting newer data
      if (!scores.has(studentId)) scores.set(studentId, {});
      if ((scores.get(studentId)![subjectId]?.length ?? 0) === 0 && cleanArr.length > 0) {
        scores.get(studentId)![subjectId] = cleanArr;
      }
      if (finalVal !== undefined && finalScores.get(studentId)?.[subjectId] === undefined) {
        if (!finalScores.has(studentId)) finalScores.set(studentId, {});
        finalScores.get(studentId)![subjectId] = finalVal;
      }
      if (compNote && !competencyNotes.get(studentId)?.[subjectId]) {
        if (!competencyNotes.has(studentId)) competencyNotes.set(studentId, {});
        competencyNotes.get(studentId)![subjectId] = compNote;
      }
    }
  };

  for (const d of legacyDocs) applyDoc(d.data(), false);
  for (const d of nestedSubjectRecordDocs) applyDoc(d.data(), true);
  return { scores, finalScores, competencyNotes };
}

export function subscribeAdminDatabase(
  fallback: SasDatabase,
  onData: (db: SasDatabase) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  let schoolData: Record<string, unknown> | undefined;
  let classDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let subjectDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let waliDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let inputRaporDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let inputRaporEntryDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let studentDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let scoreDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let subjectRecordDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];

  let disposed = false;
  const perAccountEntryUnsubs = new Map<string, Unsubscribe>();
  const perAccountEntryDocs = new Map<
    string,
    Array<{ id: string; data: () => Record<string, unknown> }>
  >();

  const ready = {
    school: false,
    classes: false,
    subjects: false,
    wali: false,
    inputRapor: false,
    inputRaporEntries: false,
    students: false,
    scores: false,
    subjectRecords: false,
  };

  function syncPerAccountEntryListeners() {
    if (disposed) return;
    const activeIds = new Set(
      inputRaporDocs
        .map((d) => d.id)
        .filter((id) => isValidSafeDocId(id))
    );
    // Unsubscribe removed accounts
    for (const [accId, unsub] of perAccountEntryUnsubs.entries()) {
      if (!activeIds.has(accId)) {
        unsub();
        perAccountEntryUnsubs.delete(accId);
        perAccountEntryDocs.delete(accId);
      }
    }
    // Subscribe every personal account directly so updates arrive immediately
    // even if collectionGroup('raporEntries') is partial or lagging.
    for (const accId of activeIds) {
      if (perAccountEntryUnsubs.has(accId)) continue;
      const unsub = onSnapshot(
        query(collection(db, 'inputRaporAccounts', accId, 'raporEntries'), limit(500)),
        (snap) => {
          if (disposed) return;
          perAccountEntryDocs.set(
            accId,
            snap.docs.map((d) => {
              const raw = d.data() as Record<string, unknown>;
              return {
                id: d.id,
                data: () => ({
                  ...raw,
                  accountId: clampStr(raw.accountId, 128, accId),
                  studentId: clampStr(raw.studentId, 128, d.id),
                }),
              };
            })
          );
          emitIfReady();
        },
        (err) => {
          console.warn(`Gagal membaca raporEntries untuk akun ${accId}:`, err);
        }
      );
      perAccountEntryUnsubs.set(accId, unsub);
    }
  }

  function mergeRaporEntryDocs(): InputRaporEntry[] {
    const byKey = new Map<string, InputRaporEntry>();
    const addEntry = (e: InputRaporEntry) => {
      const key = `${e.accountId}__${e.studentId}`;
      const existing = byKey.get(key);
      if (!existing || (e.updatedAt ?? '') >= (existing.updatedAt ?? '')) {
        byKey.set(key, e);
      }
    };
    for (const docs of perAccountEntryDocs.values()) {
      for (const d of docs) {
        const parsed = parseInputRaporEntryDoc(d.id, d.data());
        if (parsed) addEntry(parsed);
      }
    }
    for (const d of inputRaporEntryDocs) {
      const parsed = parseInputRaporEntryDoc(d.id, d.data());
      if (parsed) addEntry(parsed);
    }
    return Array.from(byKey.values()).sort((a, b) =>
      (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
    );
  }

  function emitIfReady() {
    if (
      !ready.school ||
      !ready.classes ||
      !ready.subjects ||
      !ready.wali ||
      !ready.inputRapor ||
      !ready.inputRaporEntries ||
      !ready.students ||
      !ready.scores ||
      !ready.subjectRecords
    ) {
      return;
    }
    const { school, printOptions } = parseSchoolDoc(schoolData, fallback);
    const classes = classDocs
      .map((d) => parseClassDoc(d.id, d.data()))
      .sort((a, b) => a.name.localeCompare(b.name));
    const mergedClassNames = Array.from(
      new Set([...(school.classes ?? [school.kelas]), ...classes.map((c) => c.name)].filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    const subjects = subjectDocs
      .map((d) => parseSubjectDoc(d.id, d.data()))
      .sort((a, b) => a.order - b.order);
    const waliKelasAccounts = waliDocs
      .map((d) => parseWaliDoc(d.id, d.data()))
      .sort((a, b) => a.className.localeCompare(b.className));
    const inputRaporAccounts = inputRaporDocs
      .map((d) => parseInputRaporAccountDoc(d.id, d.data()))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    const inputRaporEntries = mergeRaporEntryDocs();
    const subjectMaps = buildScoresByStudentMap(scoreDocs, subjectRecordDocs);
    const studentUpdatedMsById = new Map<string, number>();
    const rawStudents = studentDocs
      .map((d) => {
        const data = d.data();
        studentUpdatedMsById.set(d.id, getDocUpdatedAtMs(data));
        return parseStudentDoc(d.id, data, subjectMaps);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const students = hydrateStudentsFromInputRaporEntries(
      rawStudents,
      inputRaporEntries,
      studentUpdatedMsById
    );
    const allClassNames = collectUniqueClassNames([
      ...mergedClassNames,
      ...waliKelasAccounts.map((w) => w.className),
      ...students.map((s) => s.kelas),
      ...inputRaporEntries.map((e) => e.kelas),
    ]);

    onData({
      school: { ...school, classes: allClassNames },
      classes,
      printOptions,
      subjects,
      students,
      waliKelasAccounts,
      inputRaporAccounts,
      inputRaporEntries,
    });
  }

  const unsubs: Unsubscribe[] = [
    onSnapshot(
      doc(db, 'settings', 'school'),
      (snap) => {
        schoolData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
        ready.school = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, 'settings/school');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'classes'), limit(200)),
      (snap) => {
        classDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.classes = true;
        emitIfReady();
      },
      () => {
        ready.classes = true;
        emitIfReady();
      }
    ),
    onSnapshot(
      collection(db, 'subjects'),
      (snap) => {
        subjectDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.subjects = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'subjects');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      collection(db, 'waliKelasAccounts'),
      (snap) => {
        waliDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.wali = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'waliKelasAccounts');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      collection(db, 'inputRaporAccounts'),
      (snap) => {
        inputRaporDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.inputRapor = true;
        syncPerAccountEntryListeners();
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'inputRaporAccounts');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collectionGroup(db, 'raporEntries'), limit(500)),
      (snap) => {
        inputRaporEntryDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.inputRaporEntries = true;
        emitIfReady();
      },
      (err) => {
        console.warn('collectionGroup raporEntries tidak tersedia, beralih ke listener per akun:', err);
        ready.inputRaporEntries = true;
        syncPerAccountEntryListeners();
        emitIfReady();
      }
    ),
    onSnapshot(
      collection(db, 'students'),
      (snap) => {
        studentDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.students = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'students');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      collection(db, 'subjectScores'),
      (snap) => {
        scoreDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.scores = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'subjectScores');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collectionGroup(db, 'subjectRecords'), limit(2000)),
      (snap) => {
        subjectRecordDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.subjectRecords = true;
        emitIfReady();
      },
      () => {
        ready.subjectRecords = true;
        emitIfReady();
      }
    ),
  ];

  return () => {
    disposed = true;
    for (const u of perAccountEntryUnsubs.values()) u();
    perAccountEntryUnsubs.clear();
    for (const u of unsubs) u();
  };
}

export function subscribeInputRaporDatabase(
  fallback: SasDatabase,
  onData: (db: SasDatabase) => void,
  onError: (err: unknown) => void,
  accountId?: string
): Unsubscribe {
  let schoolData: Record<string, unknown> | undefined;
  let classDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let subjectDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let studentDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let scoreDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let subjectRecordDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let entryDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];

  const hasAccountScope = Boolean(accountId && isValidSafeDocId(accountId));
  const ready = {
    school: false,
    classes: false,
    subjects: false,
    students: false,
    scores: false,
    subjectRecords: false,
    entries: !hasAccountScope,
  };

  function emitIfReady() {
    if (
      !ready.school ||
      !ready.classes ||
      !ready.subjects ||
      !ready.students ||
      !ready.scores ||
      !ready.subjectRecords ||
      !ready.entries
    ) {
      return;
    }
    const { school, printOptions } = parseSchoolDoc(schoolData, fallback);
    const classes = classDocs
      .map((d) => parseClassDoc(d.id, d.data()))
      .sort((a, b) => a.name.localeCompare(b.name));
    const mergedClassNames = Array.from(
      new Set([...(school.classes ?? [school.kelas]), ...classes.map((c) => c.name)].filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    const subjects = subjectDocs
      .map((d) => parseSubjectDoc(d.id, d.data()))
      .sort((a, b) => a.order - b.order);
    const subjectMaps = buildScoresByStudentMap(scoreDocs, subjectRecordDocs);
    const inputRaporEntries = entryDocs
      .map((d) => parseInputRaporEntryDoc(d.id, d.data()))
      .filter((e): e is InputRaporEntry => Boolean(e))
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    const studentUpdatedMsById = new Map<string, number>();
    const rawStudents = studentDocs
      .map((d) => {
        const data = d.data();
        studentUpdatedMsById.set(d.id, getDocUpdatedAtMs(data));
        return parseStudentDoc(d.id, data, subjectMaps);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const students = hydrateStudentsFromInputRaporEntries(
      rawStudents,
      inputRaporEntries,
      studentUpdatedMsById
    );
    const allClassNames = collectUniqueClassNames([
      ...mergedClassNames,
      ...students.map((s) => s.kelas),
      ...inputRaporEntries.map((e) => e.kelas),
    ]);
    onData({
      school: { ...school, classes: allClassNames },
      classes,
      printOptions,
      subjects,
      students,
      inputRaporEntries,
    });
  }

  const unsubs: Unsubscribe[] = [
    onSnapshot(
      doc(db, 'settings', 'school'),
      (snap) => {
        schoolData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
        ready.school = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, 'settings/school');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'classes'), limit(200)),
      (snap) => {
        classDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.classes = true;
        emitIfReady();
      },
      () => {
        ready.classes = true;
        emitIfReady();
      }
    ),
    onSnapshot(
      collection(db, 'subjects'),
      (snap) => {
        subjectDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.subjects = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'subjects');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      collection(db, 'students'),
      (snap) => {
        studentDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.students = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'students');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      collection(db, 'subjectScores'),
      (snap) => {
        scoreDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.scores = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'subjectScores');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collectionGroup(db, 'subjectRecords'), limit(2000)),
      (snap) => {
        subjectRecordDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.subjectRecords = true;
        emitIfReady();
      },
      () => {
        ready.subjectRecords = true;
        emitIfReady();
      }
    ),
  ];

  if (hasAccountScope && accountId) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'inputRaporAccounts', accountId, 'raporEntries'), limit(500)),
        (snap) => {
          entryDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
          ready.entries = true;
          emitIfReady();
        },
        () => {
          ready.entries = true;
          emitIfReady();
        }
      )
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export async function pullInputRaporDatabaseOnce(
  fallback: SasDatabase,
  accountId?: string
): Promise<SasDatabase> {
  const hasAccountScope = Boolean(accountId && isValidSafeDocId(accountId));
  const [
    schoolSnap,
    classesSnap,
    subjectsSnap,
    studentsSnap,
    scoresSnap,
    recordsSnap,
    entriesSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'settings', 'school')),
    getDocs(query(collection(db, 'classes'), limit(200))).catch(() => null),
    getDocs(collection(db, 'subjects')),
    getDocs(collection(db, 'students')),
    getDocs(collection(db, 'subjectScores')),
    getDocs(query(collectionGroup(db, 'subjectRecords'), limit(2000))).catch(() => null),
    hasAccountScope && accountId
      ? getDocs(query(collection(db, 'inputRaporAccounts', accountId, 'raporEntries'), limit(500))).catch(
          () => null
        )
      : Promise.resolve(null),
  ]);

  const schoolData = schoolSnap.exists() ? (schoolSnap.data() as Record<string, unknown>) : undefined;
  const { school, printOptions } = parseSchoolDoc(schoolData, fallback);
  const classes = (classesSnap?.docs ?? [])
    .map((d) => parseClassDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.name.localeCompare(b.name));
  const mergedClassNames = Array.from(
    new Set([...(school.classes ?? [school.kelas]), ...classes.map((c) => c.name)].filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));
  const subjects = subjectsSnap.docs
    .map((d) => parseSubjectDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.order - b.order);
  const scoreDocs = scoresSnap.docs.map((d) => ({
    id: d.id,
    data: () => d.data() as Record<string, unknown>,
  }));
  const recordDocs = (recordsSnap?.docs ?? []).map((d) => ({
    id: d.id,
    data: () => d.data() as Record<string, unknown>,
  }));
  const subjectMaps = buildScoresByStudentMap(scoreDocs, recordDocs);
  const inputRaporEntries = (entriesSnap?.docs ?? [])
    .map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return parseInputRaporEntryDoc(d.id, {
        ...raw,
        accountId: clampStr(raw.accountId, 128, accountId || ''),
        studentId: clampStr(raw.studentId, 128, d.id),
      });
    })
    .filter((e): e is InputRaporEntry => Boolean(e))
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  const studentUpdatedMsById = new Map<string, number>();
  const rawStudents = studentsSnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      studentUpdatedMsById.set(d.id, getDocUpdatedAtMs(data));
      return parseStudentDoc(d.id, data, subjectMaps);
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const students = hydrateStudentsFromInputRaporEntries(
    rawStudents,
    inputRaporEntries,
    studentUpdatedMsById
  );
  const allClassNames = collectUniqueClassNames([
    ...mergedClassNames,
    ...students.map((s) => s.kelas),
    ...inputRaporEntries.map((e) => e.kelas),
  ]);
  return {
    school: { ...school, classes: allClassNames },
    classes,
    printOptions,
    subjects,
    students,
    inputRaporEntries,
  };
}

export function subscribeTeacherDatabase(
  emailRaw: string,
  fallback: SasDatabase,
  onData: (db: SasDatabase) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const email = cleanEmail(emailRaw);
  let schoolData: Record<string, unknown> | undefined;
  let subjectDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let studentDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let scoreDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let subjectRecordDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];

  const ready = {
    school: false,
    subjects: false,
    students: false,
    scores: false,
    subjectRecords: false,
  };

  function emitIfReady() {
    if (!ready.school || !ready.subjects || !ready.students || !ready.scores || !ready.subjectRecords) {
      return;
    }
    const { school, printOptions } = parseSchoolDoc(schoolData, fallback);
    const subjects = subjectDocs
      .map((d) => parseSubjectDoc(d.id, d.data()))
      .sort((a, b) => a.order - b.order);
    const subjectMaps = buildScoresByStudentMap(scoreDocs, subjectRecordDocs);
    const students = studentDocs
      .map((d) => parseStudentDoc(d.id, d.data(), subjectMaps))
      .sort((a, b) => a.name.localeCompare(b.name));
    onData({ school, printOptions, subjects, students });
  }

  const unsubs: Unsubscribe[] = [
    onSnapshot(
      doc(db, 'settings', 'school'),
      (snap) => {
        schoolData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
        ready.school = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, 'settings/school');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'subjects'), where('teacherEmail', '==', email)),
      (snap) => {
        subjectDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.subjects = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'subjects');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'students'), where('allowedTeacherEmails', 'array-contains', email)),
      (snap) => {
        studentDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.students = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'students');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'subjectScores'), where('teacherEmail', '==', email)),
      (snap) => {
        scoreDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.scores = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'subjectScores');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collectionGroup(db, 'subjectRecords'), where('teacherEmail', '==', email), limit(1500)),
      (snap) => {
        subjectRecordDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.subjectRecords = true;
        emitIfReady();
      },
      () => {
        ready.subjectRecords = true;
        emitIfReady();
      }
    ),
  ];

  return () => {
    for (const u of unsubs) u();
  };
}

export function subscribeWaliKelasDatabase(
  emailRaw: string,
  fallback: SasDatabase,
  onData: (payload: {
    db: SasDatabase;
    managedClasses: string[];
    waliProfiles: WaliKelasAccount[];
  }) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const email = cleanEmail(emailRaw);
  let schoolData: Record<string, unknown> | undefined;
  let subjectDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let waliDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let studentDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let scoreDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let subjectRecordDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];

  const ready = {
    school: false,
    subjects: false,
    wali: false,
    students: false,
    scores: false,
    subjectRecords: false,
  };

  function emitIfReady() {
    if (
      !ready.school ||
      !ready.subjects ||
      !ready.wali ||
      !ready.students ||
      !ready.scores ||
      !ready.subjectRecords
    ) {
      return;
    }
    const { school, printOptions } = parseSchoolDoc(schoolData, fallback);
    const subjects = subjectDocs
      .map((d) => parseSubjectDoc(d.id, d.data()))
      .sort((a, b) => a.order - b.order);
    const waliProfiles = waliDocs
      .map((d) => parseWaliDoc(d.id, d.data()))
      .sort((a, b) => a.className.localeCompare(b.className));
    const managedClasses = Array.from(
      new Set(waliProfiles.map((w) => w.className.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    const subjectMaps = buildScoresByStudentMap(scoreDocs, subjectRecordDocs);
    const students = studentDocs
      .map((d) => parseStudentDoc(d.id, d.data(), subjectMaps))
      .sort((a, b) => a.name.localeCompare(b.name));

    onData({
      db: { school, printOptions, subjects, students, waliKelasAccounts: waliProfiles },
      managedClasses,
      waliProfiles,
    });
  }

  const unsubs: Unsubscribe[] = [
    onSnapshot(
      doc(db, 'settings', 'school'),
      (snap) => {
        schoolData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
        ready.school = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, 'settings/school');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'subjects'), where('allowedViewerEmails', 'array-contains', email)),
      (snap) => {
        subjectDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.subjects = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'subjects');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'waliKelasAccounts'), where('waliEmail', '==', email)),
      (snap) => {
        waliDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.wali = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'waliKelasAccounts');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'students'), where('allowedWaliEmails', 'array-contains', email)),
      (snap) => {
        studentDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.students = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'students');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(collection(db, 'subjectScores'), where('allowedWaliEmails', 'array-contains', email)),
      (snap) => {
        scoreDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.scores = true;
        emitIfReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'subjectScores');
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    ),
    onSnapshot(
      query(
        collectionGroup(db, 'subjectRecords'),
        where('allowedWaliEmails', 'array-contains', email),
        limit(1500)
      ),
      (snap) => {
        subjectRecordDocs = snap.docs as Array<{ id: string; data: () => Record<string, unknown> }>;
        ready.subjectRecords = true;
        emitIfReady();
      },
      () => {
        ready.subjectRecords = true;
        emitIfReady();
      }
    ),
  ];

  return () => {
    for (const u of unsubs) u();
  };
}

// --- Firestore Public Branding & Write Operations ---

export interface PublicAppBranding {
  appName: string;
  appLogoUrl: string;
  appLogoPreset: ReturnType<typeof sanitizeAppLogoPreset>;
  appLogoColor: ReturnType<typeof sanitizeAppLogoColor>;
}

export async function fetchPublicBrandingFirestore(): Promise<PublicAppBranding | null> {
  try {
    const snap = await getDoc(doc(db, 'publicBranding', 'app'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      appName: clampStr(data.appName, 60, 'RaporSAS'),
      appLogoUrl: sanitizeAppLogoUrl(typeof data.appLogoUrl === 'string' ? data.appLogoUrl : ''),
      appLogoPreset: sanitizeAppLogoPreset(
        typeof data.appLogoPreset === 'string' ? data.appLogoPreset : undefined
      ),
      appLogoColor: sanitizeAppLogoColor(
        typeof data.appLogoColor === 'string' ? data.appLogoColor : undefined
      ),
    };
  } catch {
    return null;
  }
}

export async function syncPublicBrandingFirestore(school: SchoolConfig): Promise<void> {
  const payload = {
    appName: clampStr(school.appName, 60, 'RaporSAS'),
    appLogoUrl: sanitizeAppLogoUrl(school.appLogoUrl),
    appLogoPreset: sanitizeAppLogoPreset(school.appLogoPreset),
    appLogoColor: sanitizeAppLogoColor(school.appLogoColor),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'publicBranding', 'app'), payload);
}

export async function saveSchoolConfigFirestore(
  school: SchoolConfig,
  printOptions: PrintOptions,
  options?: {
    students?: Student[];
    waliKelasAccounts?: WaliKelasAccount[];
    existingClasses?: SchoolClass[];
  }
): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'school'), buildSchoolPayload(school, printOptions));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/school');
  }

  // Keep public non-PII branding doc synced for login page & all personal accounts
  await syncPublicBrandingFirestore(school).catch(() => {
    // Non-fatal: settings/school is already saved
  });

  // Keep /classes/{classId} in sync with settings/school.classes so personal accounts
  // always receive every class created/managed in the main Admin account.
  const classNames = collectUniqueClassNames([school.kelas, ...(school.classes ?? [])]);
  if (classNames.length === 0 || !options) return;
  const existingById = new Map((options.existingClasses ?? []).map((c) => [c.id, c]));
  const waliByClass = collectWaliByClassMap(options.waliKelasAccounts ?? []);
  const countByClass = new Map<string, number>();
  for (const st of options.students ?? []) {
    const k = clampStr(st.kelas, 30, school.kelas || 'X-1').toLowerCase();
    if (k) countByClass.set(k, (countByClass.get(k) ?? 0) + 1);
  }

  const classOps: BatchOp[] = [];
  for (const className of classNames) {
    const classId = makeClassDocId(className);
    if (existingById.has(classId)) continue;
    const matchedWali = waliByClass.get(className.toLowerCase());
    const count = countByClass.get(className.toLowerCase()) ?? 0;
    classOps.push((batch) =>
      batch.set(doc(db, 'classes', classId), buildSchoolClassPayload(className, count, matchedWali))
    );
  }
  if (classOps.length > 0) {
    await commitInChunks(classOps, 'classes', { chunkSize: 10, concurrency: 3 });
  }
}

export async function addStudentFirestore(
  studentData: Omit<Student, 'id'>,
  currentDb: SasDatabase,
  options?: {
    isLimitedOperator?: boolean;
    operatorAccount?: OperatorAccountMeta;
    source?: 'manual' | 'import' | 'sync';
  }
): Promise<Student> {
  const uid = auth.currentUser?.uid || 'system';
  const id = `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const opMeta =
    options?.operatorAccount && isValidSafeDocId(options.operatorAccount.id)
      ? options.operatorAccount
      : undefined;
  const waliAccounts = currentDb.waliKelasAccounts ?? [];
  const waliMap = collectWaliEmailsByClass(waliAccounts);
  const waliByClass = collectWaliByClassMap(waliAccounts);
  const className = clampStr(studentData.kelas, 30, currentDb.school.kelas || 'X-1');
  const classId = makeClassDocId(className);
  const matchedWali = waliByClass.get(className.toLowerCase());

  const student: Student = {
    ...studentData,
    id,
    classId,
    ...(matchedWali?.id ? { waliKelasId: toFirestoreDocId(matchedWali.id, 'wali') } : {}),
    ...(opMeta
      ? {
          lastInputByAccountId: toFirestoreDocId(opMeta.id, 'irap'),
          lastInputByUsername: clampStr(opMeta.username, 40, '').toLowerCase(),
        }
      : {}),
  };
  const payload = buildStudentPayload(
    student,
    currentDb.subjects,
    waliMap,
    currentDb.school.kelas,
    opMeta,
    waliByClass
  );

  const ops: BatchOp[] = [
    (batch) => batch.set(doc(db, 'students', id), payload),
  ];

  if (!options?.isLimitedOperator) {
    const classStudentCount =
      currentDb.students.filter(
        (s) => (s.kelas || currentDb.school.kelas || '').trim().toLowerCase() === className.toLowerCase()
      ).length + 1;
    ops.push((batch) =>
      batch.set(
        doc(db, 'classes', classId),
        buildSchoolClassPayload(className, classStudentCount, matchedWali)
      )
    );
  }

  if (opMeta) {
    const safeAccountId = toFirestoreDocId(opMeta.id, 'irap');
    const entryFields = buildInputRaporEntryFields(
      opMeta,
      id,
      student,
      currentDb.school,
      currentDb.subjects,
      options?.source ?? 'manual',
      uid
    );
    ops.push((batch) =>
      batch.set(doc(db, 'inputRaporAccounts', safeAccountId, 'raporEntries', id), {
        ...entryFields,
        createdByUid: clampStr(uid, 128, 'system'),
        createdAt: serverTimestamp(),
      })
    );
    const accStuLinkId = makeJoinDocId(safeAccountId, id);
    ops.push((batch) =>
      batch.set(
        doc(db, 'accountStudentLinks', accStuLinkId),
        buildAccountStudentLinkPayload(
          opMeta,
          student,
          classId,
          entryFields.filledSubjectsCount,
          options?.source ?? 'manual',
          entryFields.averageFinalScore
        )
      )
    );
  }

  const subjectById = buildResolvedSubjectMap(currentDb.subjects);
  for (const subId of collectStudentSubjectKeys(student)) {
    const safeSubId = toFirestoreDocId(subId, 'sub');
    const subj = getSubjectOrFallback(subjectById, subId);
    const scoreId = makeScoreDocId(id, subId);
    const docData = buildSubjectScoreDocData(
      id,
      subId,
      subj,
      payload.allowedWaliEmails,
      student,
      uid,
      classId
    );
    const hasData =
      docData.scores.length > 0 ||
      docData.finalScore !== undefined ||
      Boolean(docData.competencyNote);
    if (hasData) {
      ops.push((batch) => batch.set(doc(db, 'students', id, 'subjectRecords', safeSubId), docData));
      ops.push((batch) => batch.set(doc(db, 'subjectScores', scoreId), docData));
    }
  }

  const nextClasses = Array.from(
    new Set([...(currentDb.school.classes ?? [currentDb.school.kelas]), payload.kelas].filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));

  if (!options?.isLimitedOperator && nextClasses.length !== (currentDb.school.classes ?? []).length) {
    ops.push((batch) =>
      batch.set(
        doc(db, 'settings', 'school'),
        buildSchoolPayload({ ...currentDb.school, classes: nextClasses }, currentDb.printOptions)
      )
    );
  }

  await commitInChunks(ops, `students/${id}`);
  return student;
}

export async function updateStudentFirestore(
  student: Student,
  currentDb: SasDatabase,
  options?: {
    isLimitedOperator?: boolean;
    operatorAccount?: OperatorAccountMeta;
    source?: 'manual' | 'import' | 'sync';
  }
): Promise<void> {
  const uid = auth.currentUser?.uid || 'system';
  const studentId = toFirestoreDocId(student.id, 'stu');
  const opMeta =
    options?.operatorAccount && isValidSafeDocId(options.operatorAccount.id)
      ? options.operatorAccount
      : undefined;
  const waliAccounts = currentDb.waliKelasAccounts ?? [];
  const waliMap = collectWaliEmailsByClass(waliAccounts);
  const waliByClass = collectWaliByClassMap(waliAccounts);
  const className = clampStr(student.kelas, 30, currentDb.school.kelas || 'X-1');
  const classId = makeClassDocId(className);
  const matchedWali = waliByClass.get(className.toLowerCase());

  const studentWithMeta: Student = {
    ...student,
    id: studentId,
    classId,
    ...(matchedWali?.id ? { waliKelasId: toFirestoreDocId(matchedWali.id, 'wali') } : {}),
    ...(opMeta
      ? {
          lastInputByAccountId: toFirestoreDocId(opMeta.id, 'irap'),
          lastInputByUsername: clampStr(opMeta.username, 40, '').toLowerCase(),
        }
      : {}),
  };
  const payload = buildStudentPayload(
    studentWithMeta,
    currentDb.subjects,
    waliMap,
    currentDb.school.kelas,
    opMeta,
    waliByClass
  );
  const subjectById = buildResolvedSubjectMap(currentDb.subjects);

  const prevStudent = currentDb.students.find((s) => s.id === student.id || s.id === studentId);
  const allSubKeys = new Set<string>([
    ...collectStudentSubjectKeys(student),
    ...(prevStudent ? collectStudentSubjectKeys(prevStudent) : []),
  ]);

  const ops: BatchOp[] = [
    (batch) => batch.set(doc(db, 'students', studentId), payload),
  ];

  // Ensure /classes/{classId} exists and reflects updated counts when Admin updates student class
  if (!options?.isLimitedOperator) {
    const prevClassName = prevStudent?.kelas?.trim() || '';
    const classChanged = prevClassName.toLowerCase() !== className.toLowerCase();
    if (classChanged || !(currentDb.classes ?? []).some((c) => c.id === classId)) {
      const nextCount = currentDb.students.filter((s) => {
        const effectiveClass = s.id === studentId ? className : (s.kelas || currentDb.school.kelas || '');
        return effectiveClass.trim().toLowerCase() === className.toLowerCase();
      }).length + (prevStudent ? 0 : 1);
      ops.push((batch) =>
        batch.set(doc(db, 'classes', classId), buildSchoolClassPayload(className, nextCount, matchedWali))
      );
      if (classChanged && prevClassName) {
        const prevClassId = makeClassDocId(prevClassName);
        const prevWali = waliByClass.get(prevClassName.toLowerCase());
        const prevCount = currentDb.students.filter((s) => {
          const effectiveClass = s.id === studentId ? className : (s.kelas || currentDb.school.kelas || '');
          return effectiveClass.trim().toLowerCase() === prevClassName.toLowerCase();
        }).length;
        ops.push((batch) =>
          batch.set(doc(db, 'classes', prevClassId), buildSchoolClassPayload(prevClassName, prevCount, prevWali))
        );
      }
    }
  }

  // Keep connected 1-to-Many raporEntries synchronized (for explicit operator OR attributed student edited by Admin)
  let effectiveOpMeta: OperatorAccountMeta | undefined = opMeta;
  if (!effectiveOpMeta && !options?.isLimitedOperator && (studentWithMeta.lastInputByAccountId || studentWithMeta.lastInputByUsername)) {
    const targetUsername = clampStr(studentWithMeta.lastInputByUsername, 40, '').toLowerCase();
    const matchedAcc = (currentDb.inputRaporAccounts ?? []).find(
      (a) =>
        (studentWithMeta.lastInputByAccountId && a.id === studentWithMeta.lastInputByAccountId) ||
        (targetUsername && a.username.trim().toLowerCase() === targetUsername)
    );
    if (matchedAcc) {
      effectiveOpMeta = {
        id: matchedAcc.id,
        username: matchedAcc.username,
        fullName: matchedAcc.fullName || matchedAcc.username,
      };
    }
  }

  if (effectiveOpMeta) {
    const safeAccountId = toFirestoreDocId(effectiveOpMeta.id, 'irap');
    const entryRef = doc(db, 'inputRaporAccounts', safeAccountId, 'raporEntries', studentId);
    const entryFields = buildInputRaporEntryFields(
      effectiveOpMeta,
      studentId,
      studentWithMeta,
      currentDb.school,
      currentDb.subjects,
      options?.source ?? 'manual',
      uid
    );
    const existingSnap = await getDoc(entryRef).catch(() => null);
    if (existingSnap && existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      const createdByUid = clampStr(existingData.createdByUid, 128, uid);
      const createdAt = existingData.createdAt ?? serverTimestamp();
      ops.push((batch) =>
        batch.set(entryRef, {
          ...entryFields,
          createdByUid,
          createdAt,
        })
      );
    } else if (opMeta) {
      ops.push((batch) =>
        batch.set(entryRef, {
          ...entryFields,
          createdByUid: clampStr(uid, 128, 'system'),
          createdAt: serverTimestamp(),
        })
      );
    }
    if (opMeta || (existingSnap && existingSnap.exists())) {
      const accStuLinkId = makeJoinDocId(safeAccountId, studentId);
      ops.push((batch) =>
        batch.set(
          doc(db, 'accountStudentLinks', accStuLinkId),
          buildAccountStudentLinkPayload(
            effectiveOpMeta,
            studentWithMeta,
            classId,
            entryFields.filledSubjectsCount,
            options?.source ?? 'manual',
            entryFields.averageFinalScore
          )
        )
      );
    }
  }

  for (const subId of allSubKeys) {
    const safeSubId = toFirestoreDocId(subId, 'sub');
    const subj = getSubjectOrFallback(subjectById, subId);
    const scoreId = makeScoreDocId(studentId, subId);
    const docData = buildSubjectScoreDocData(
      studentId,
      subId,
      subj,
      payload.allowedWaliEmails,
      student,
      uid,
      classId
    );
    const hasData =
      docData.scores.length > 0 ||
      docData.finalScore !== undefined ||
      Boolean(docData.competencyNote);

    if (hasData) {
      ops.push((batch) =>
        batch.set(doc(db, 'students', studentId, 'subjectRecords', safeSubId), docData)
      );
      ops.push((batch) => batch.set(doc(db, 'subjectScores', scoreId), docData));
    } else if (prevStudent) {
      if (options?.isLimitedOperator) {
        const emptyData = {
          studentId,
          subjectId: safeSubId,
          classId,
          teacherEmail: cleanEmail(subj.teacherEmail),
          allowedWaliEmails: payload.allowedWaliEmails,
          scores: [],
          updatedByUid: uid,
          updatedAt: serverTimestamp(),
        };
        ops.push((batch) =>
          batch.set(doc(db, 'students', studentId, 'subjectRecords', safeSubId), emptyData)
        );
        ops.push((batch) => batch.set(doc(db, 'subjectScores', scoreId), emptyData));
      } else {
        ops.push((batch) =>
          batch.delete(doc(db, 'students', studentId, 'subjectRecords', safeSubId))
        );
        ops.push((batch) => batch.delete(doc(db, 'subjectScores', scoreId)));
      }
    }
  }

  // Keep M:N studentSubjectLinks synchronized for Admin updates
  if (!options?.isLimitedOperator) {
    const enrolledSet = new Set(
      (studentWithMeta.enrolledSubjectIds ?? []).map((s) => toFirestoreDocId(s, 'sub'))
    );
    const linkSubKeys = new Set<string>([
      ...Array.from(allSubKeys).map((k) => toFirestoreDocId(k, 'sub')),
      ...enrolledSet,
    ]);
    for (const safeSubId of linkSubKeys) {
      const subj = getSubjectOrFallback(subjectById, safeSubId);
      const enrolled = enrolledSet.has(safeSubId);
      const scoreArr = clampScoreArray(student.scores?.[safeSubId] ?? student.scores?.[subj.id]);
      const finalVal = clampFinalScore(
        student.finalScores?.[safeSubId] ?? student.finalScores?.[subj.id]
      );
      const compNote = clampStr(
        student.competencyNotes?.[safeSubId] ?? student.competencyNotes?.[subj.id],
        1000,
        ''
      );
      const hasScores = scoreArr.length > 0 || finalVal !== undefined || Boolean(compNote);
      if (enrolled || hasScores) {
        ops.push((batch) =>
          batch.set(
            doc(db, 'studentSubjectLinks', makeJoinDocId(studentId, safeSubId)),
            buildStudentSubjectLinkPayload(
              studentWithMeta,
              subj,
              classId,
              payload.allowedWaliEmails,
              enrolled,
              hasScores
            )
          )
        );
      }
    }
  }

  await commitInChunks(ops, `students/${studentId}`);
}

export async function deleteStudentFirestore(
  studentId: string,
  subjectIds: string[],
  inputRaporAccountIds: string[] = []
): Promise<void> {
  const safeStudentId = toFirestoreDocId(studentId, 'stu');
  const ops: BatchOp[] = [(batch) => batch.delete(doc(db, 'students', safeStudentId))];
  for (const subId of subjectIds) {
    const safeSubId = toFirestoreDocId(subId, 'sub');
    ops.push((batch) =>
      batch.delete(doc(db, 'students', safeStudentId, 'subjectRecords', safeSubId))
    );
    ops.push((batch) =>
      batch.delete(doc(db, 'subjectScores', makeScoreDocId(safeStudentId, subId)))
    );
  }
  for (const accId of inputRaporAccountIds) {
    if (!isValidSafeDocId(accId)) continue;
    ops.push((batch) =>
      batch.delete(doc(db, 'inputRaporAccounts', accId, 'raporEntries', safeStudentId))
    );
  }
  await commitInChunks(ops, `students/${safeStudentId}`);
}

export async function importStudentsFirestore(
  payload: {
    students: ImportStudentPayloadItem[];
    duplicateMode: 'skip' | 'update' | 'add';
    applySchoolFromFirst: boolean;
  },
  currentDb: SasDatabase
): Promise<{
  students: Student[];
  school: SchoolConfig;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
}> {
  const waliAccounts = currentDb.waliKelasAccounts ?? [];
  const waliMap = collectWaliEmailsByClass(waliAccounts);
  const waliByClass = collectWaliByClassMap(waliAccounts);
  const subjIds = currentDb.subjects.map((s) => s.id);
  const nextSchool: SchoolConfig = { ...currentDb.school };
  const classSet = new Set<string>(nextSchool.classes ?? [nextSchool.kelas]);
  const nextStudents = [...currentDb.students];
  const ops: BatchOp[] = [];

  let importedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let appliedSchool = false;

  payload.students.forEach((raw, idx) => {
    const name = clampStr(raw.name, 120, '').toUpperCase();
    if (!name) {
      skippedCount += 1;
      return;
    }
    const nis = clampStr(raw.nis, 30, '-');
    const nisn = clampStr(raw.nisn, 30, '-');
    const kelas = clampStr(raw.kelas, 30, nextSchool.kelas) || nextSchool.kelas;
    const namaSekolah = clampStr(raw.namaSekolah, 120, '');
    const alamatSekolah = clampStr(raw.alamatSekolah, 200, '');
    const fase = clampStr(raw.fase, 10, '');
    const semester = clampStr(raw.semester, 10, '');
    const tahunPelajaran = clampStr(raw.tahunPelajaran, 20, '');

    if (payload.applySchoolFromFirst && !appliedSchool) {
      if (namaSekolah) nextSchool.namaSekolah = namaSekolah.toUpperCase();
      if (alamatSekolah) nextSchool.alamatSekolah = alamatSekolah.toUpperCase();
      if (kelas) nextSchool.kelas = kelas;
      if (fase) nextSchool.fase = fase;
      if (semester) nextSchool.semester = semester;
      if (tahunPelajaran) nextSchool.tahunPelajaran = tahunPelajaran;
      appliedSchool = true;
    }

    classSet.add(kelas);

    const existingIdx =
      payload.duplicateMode === 'add'
        ? -1
        : nextStudents.findIndex((st) => {
            const sameNis =
              nis !== '-' && st.nis !== '-' && st.nis.toLowerCase() === nis.toLowerCase();
            const sameNameAndClass =
              st.name.toLowerCase() === name.toLowerCase() &&
              st.kelas.toLowerCase() === kelas.toLowerCase();
            return sameNis || sameNameAndClass;
          });

    if (existingIdx !== -1) {
      if (payload.duplicateMode === 'skip') {
        skippedCount += 1;
        return;
      }
      const existing = nextStudents[existingIdx];
      const merged: Student = {
        ...existing,
        classId: makeClassDocId(kelas),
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
      nextStudents[existingIdx] = merged;
      const docPayload = buildStudentPayload(
        merged,
        currentDb.subjects,
        waliMap,
        nextSchool.kelas,
        undefined,
        waliByClass
      );
      ops.push((batch) =>
        batch.set(doc(db, 'students', toFirestoreDocId(merged.id, 'stu')), docPayload)
      );
      updatedCount += 1;
      return;
    }

    const newStudent: Student = {
      id: `stu_${Date.now()}_${idx}`,
      classId: makeClassDocId(kelas),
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
    nextStudents.push(newStudent);
    const docPayload = buildStudentPayload(
      newStudent,
      currentDb.subjects,
      waliMap,
      nextSchool.kelas,
      undefined,
      waliByClass
    );
    ops.push((batch) => batch.set(doc(db, 'students', newStudent.id), docPayload));
    importedCount += 1;
  });

  nextSchool.classes = Array.from(classSet).filter(Boolean).sort((a, b) => a.localeCompare(b));
  ops.push((batch) =>
    batch.set(doc(db, 'settings', 'school'), buildSchoolPayload(nextSchool, currentDb.printOptions))
  );
  // Keep 1-to-Many /classes docs updated with accurate student counts
  for (const clsName of nextSchool.classes) {
    const classId = makeClassDocId(clsName);
    const count = nextStudents.filter(
      (s) => (s.kelas || nextSchool.kelas || '').trim().toLowerCase() === clsName.toLowerCase()
    ).length;
    const matchedWali = waliByClass.get(clsName.toLowerCase());
    ops.push((batch) =>
      batch.set(doc(db, 'classes', classId), buildSchoolClassPayload(clsName, count, matchedWali))
    );
  }

  await commitInChunks(ops, 'students');
  return {
    students: nextStudents,
    school: nextSchool,
    importedCount,
    updatedCount,
    skippedCount,
  };
}

export async function saveSubjectsListFirestore(
  nextSubjects: Subject[],
  currentDb: SasDatabase
): Promise<void> {
  const waliAccounts = currentDb.waliKelasAccounts ?? [];
  const allowedViewerEmails = collectAllViewerEmails(waliAccounts);
  const waliMap = collectWaliEmailsByClass(waliAccounts);
  const prevIds = new Set(currentDb.subjects.map((s) => toFirestoreDocId(s.id, 'sub')));
  const firestorePrevIds = new Set<string>();
  let hasFirestoreSnapshot = false;
  try {
    const existingSnap = await getDocs(collection(db, 'subjects'));
    hasFirestoreSnapshot = true;
    for (const d of existingSnap.docs) {
      prevIds.add(d.id);
      firestorePrevIds.add(d.id);
    }
  } catch {
    // Fallback to in-memory subject IDs if snapshot read is unavailable
  }
  const baselinePrevIds = hasFirestoreSnapshot ? firestorePrevIds : prevIds;
  const nextIds = new Set(nextSubjects.map((s) => toFirestoreDocId(s.id, 'sub')));

  const normalizedSubjects: Subject[] = nextSubjects.map((s, idx) => ({
    ...s,
    id: toFirestoreDocId(s.id, `sub_${idx + 1}`),
    order: idx + 1,
    teacherEmail: cleanEmail(s.teacherEmail),
  }));

  const addedIds = normalizedSubjects
    .map((s) => s.id)
    .filter((id) => !baselinePrevIds.has(id));

  const ops: BatchOp[] = [];
  for (const prevId of prevIds) {
    if (!nextIds.has(prevId)) {
      ops.push((batch) => batch.delete(doc(db, 'subjects', prevId)));
    }
  }

  for (const subj of normalizedSubjects) {
    ops.push((batch) =>
      batch.set(doc(db, 'subjects', subj.id), {
        schoolId: 'school',
        name: clampStr(subj.name, 120, 'Mata Pelajaran'),
        group: clampStr(subj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: subj.order,
        teacherUsername: clampStr(subj.teacherUsername, 40, `guru_${subj.id}`).toLowerCase(),
        teacherEmail: cleanEmail(subj.teacherEmail),
        teacherName: clampStr(subj.teacherName, 100, ''),
        teacherNip: clampStr(subj.teacherNip, 40, ''),
        hasPassword: Boolean(subj.hasPassword),
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      })
    );
  }

  // Re-sync student enrolledSubjectIds & allowedTeacherEmails
  for (const st of currentDb.students) {
    const baseEnrolled =
      Array.isArray(st.enrolledSubjectIds) && st.enrolledSubjectIds.length > 0
        ? st.enrolledSubjectIds.map((id) => toFirestoreDocId(id, 'sub')).filter((id) => nextIds.has(id))
        : normalizedSubjects.map((s) => s.id);
    const mergedSet = new Set(baseEnrolled);
    for (const addedId of addedIds) {
      mergedSet.add(addedId);
    }
    const syncedStudent: Student = {
      ...st,
      enrolledSubjectIds: normalizedSubjects
        .map((s) => s.id)
        .filter((id) => mergedSet.has(id)),
    };
    const stPayload = buildStudentPayload(
      syncedStudent,
      normalizedSubjects,
      waliMap,
      currentDb.school.kelas
    );
    ops.push((batch) =>
      batch.set(doc(db, 'students', toFirestoreDocId(st.id, 'stu')), stPayload)
    );
  }

  await commitInChunks(ops, 'subjects');
}

async function readTeacherCredentialDoc(username: string): Promise<{
  passwordHash: string;
  subjectIds: string[];
  displayName: string;
} | null> {
  if (!isValidCredentialUsername(username)) return null;
  try {
    const snap = await getDoc(doc(db, 'teacherCredentials', username));
    if (!snap.exists()) return null;
    const data = snap.data();
    const passwordHash = clampStr(data.passwordHash, 200, '');
    if (!passwordHash) return null;
    const subjectIds = Array.isArray(data.subjectIds)
      ? data.subjectIds.map((s) => clampStr(s, 120, '')).filter(Boolean)
      : [];
    return {
      passwordHash,
      subjectIds,
      displayName: clampStr(data.displayName, 100, ''),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `teacherCredentials/${username}`);
  }
}

export async function saveSubjectAccountFirestore(
  subjectId: string,
  payload: {
    teacherUsername: string;
    teacherEmail?: string;
    teacherName: string;
    teacherNip: string;
    hasPassword?: boolean;
    passwordHash?: string;
  },
  currentDb: SasDatabase
): Promise<void> {
  const safeSubjectId = toFirestoreDocId(subjectId, 'sub');
  const nextEmail = cleanEmail(payload.teacherEmail);
  const waliAccounts = currentDb.waliKelasAccounts ?? [];
  const allowedViewerEmails = collectAllViewerEmails(waliAccounts);
  const waliMap = collectWaliEmailsByClass(waliAccounts);
  const uid = auth.currentUser?.uid || 'system';

  const existingSubject = currentDb.subjects.find((s) => s.id === subjectId);
  if (!existingSubject) return;

  const oldUsername = clampStr(existingSubject.teacherUsername, 40, '').toLowerCase();
  const nextUsername = clampStr(
    payload.teacherUsername,
    40,
    oldUsername || `guru_${safeSubjectId}`
  ).toLowerCase();

  if (!isValidCredentialUsername(nextUsername)) {
    throw new Error(
      'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).'
    );
  }
  if (
    nextUsername === 'admin' ||
    waliAccounts.some((w) => w.username.trim().toLowerCase() === nextUsername)
  ) {
    throw new Error('Username tidak boleh sama dengan username Admin atau akun Wali Kelas.');
  }

  let resolvedPasswordHash = clampStr(payload.passwordHash, 200, '');
  let existingOldCred: Awaited<ReturnType<typeof readTeacherCredentialDoc>> = null;
  if (oldUsername && oldUsername !== nextUsername) {
    existingOldCred = await readTeacherCredentialDoc(oldUsername);
  }
  if (!resolvedPasswordHash) {
    const existingNewCred = await readTeacherCredentialDoc(nextUsername);
    if (existingNewCred?.passwordHash) {
      resolvedPasswordHash = existingNewCred.passwordHash;
    } else if (existingOldCred?.passwordHash) {
      resolvedPasswordHash = existingOldCred.passwordHash;
    }
  }

  const nextHasPassword =
    Boolean(resolvedPasswordHash) ||
    (typeof payload.hasPassword === 'boolean'
      ? payload.hasPassword
      : Boolean(existingSubject.hasPassword));

  const updatedSubjects = currentDb.subjects.map((s) =>
    s.id === subjectId
      ? {
          ...s,
          teacherUsername: nextUsername,
          teacherEmail: nextEmail,
          teacherName: clampStr(payload.teacherName, 100, s.teacherName),
          teacherNip: clampStr(payload.teacherNip, 40, ''),
          hasPassword: nextHasPassword,
        }
      : resolvedPasswordHash && s.teacherUsername.trim().toLowerCase() === nextUsername
        ? { ...s, hasPassword: true }
        : s
  );

  const targetSubj = updatedSubjects.find((s) => s.id === subjectId);
  if (!targetSubj) return;

  const ops: BatchOp[] = [
    (batch) =>
      batch.set(doc(db, 'subjects', safeSubjectId), {
        name: clampStr(targetSubj.name, 120, 'Mata Pelajaran'),
        group: clampStr(targetSubj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: targetSubj.order,
        teacherUsername: targetSubj.teacherUsername,
        teacherEmail: nextEmail,
        teacherName: targetSubj.teacherName,
        teacherNip: targetSubj.teacherNip,
        hasPassword: nextHasPassword,
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      }),
  ];

  // Keep shared-username subjects in sync if a password was set
  for (const other of updatedSubjects) {
    if (
      other.id !== subjectId &&
      resolvedPasswordHash &&
      other.teacherUsername.trim().toLowerCase() === nextUsername
    ) {
      ops.push((batch) =>
        batch.set(doc(db, 'subjects', toFirestoreDocId(other.id, 'sub')), {
          name: clampStr(other.name, 120, 'Mata Pelajaran'),
          group: clampStr(other.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
          order: other.order,
          teacherUsername: nextUsername,
          teacherEmail: cleanEmail(other.teacherEmail),
          teacherName: clampStr(other.teacherName, 100, ''),
          teacherNip: clampStr(other.teacherNip, 40, ''),
          hasPassword: true,
          allowedViewerEmails,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // Sync hashed credential record for username/password login
  const subjectsForNextUsername = Array.from(
    new Set(
      updatedSubjects
        .filter((s) => s.teacherUsername.trim().toLowerCase() === nextUsername)
        .map((s) => toFirestoreDocId(s.id, 'sub'))
        .filter(Boolean)
    )
  ).slice(0, 40);

  if (resolvedPasswordHash && subjectsForNextUsername.length > 0) {
    ops.push((batch) =>
      batch.set(doc(db, 'teacherCredentials', nextUsername), {
        username: nextUsername,
        passwordHash: resolvedPasswordHash,
        subjectIds: subjectsForNextUsername,
        displayName: clampStr(targetSubj.teacherName, 100, nextUsername),
        updatedAt: serverTimestamp(),
      })
    );
  }

  if (oldUsername && oldUsername !== nextUsername && isValidCredentialUsername(oldUsername)) {
    const remainingOldSubjects = updatedSubjects.filter(
      (s) => s.teacherUsername.trim().toLowerCase() === oldUsername
    );
    const remainingOldSubjectIds = Array.from(
      new Set(remainingOldSubjects.map((s) => toFirestoreDocId(s.id, 'sub')).filter(Boolean))
    ).slice(0, 40);

    if (remainingOldSubjectIds.length === 0) {
      ops.push((batch) => batch.delete(doc(db, 'teacherCredentials', oldUsername)));
    } else if (existingOldCred?.passwordHash) {
      ops.push((batch) =>
        batch.set(doc(db, 'teacherCredentials', oldUsername), {
          username: oldUsername,
          passwordHash: existingOldCred.passwordHash,
          subjectIds: remainingOldSubjectIds,
          displayName: clampStr(
            remainingOldSubjects[0]?.teacherName,
            100,
            existingOldCred.displayName || oldUsername
          ),
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // Propagate allowedTeacherEmails on students and teacherEmail on subjectScores
  for (const st of currentDb.students) {
    const safeStudentId = toFirestoreDocId(st.id, 'stu');
    const stPayload = buildStudentPayload(st, updatedSubjects, waliMap, currentDb.school.kelas);
    ops.push((batch) => batch.set(doc(db, 'students', safeStudentId), stPayload));

    if (st.scores[subjectId]) {
      const scoreId = makeScoreDocId(safeStudentId, safeSubjectId);
      ops.push((batch) =>
        batch.set(doc(db, 'subjectScores', scoreId), {
          studentId: safeStudentId,
          subjectId: safeSubjectId,
          teacherEmail: nextEmail,
          allowedWaliEmails: stPayload.allowedWaliEmails,
          scores: clampScoreArray(st.scores[subjectId]),
          updatedByUid: uid,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  await commitInChunks(ops, `subjects/${safeSubjectId}`);
}

export async function saveAllSubjectAccountsFirestore(
  items: Array<{
    subjectId: string;
    teacherUsername: string;
    teacherEmail?: string;
    teacherName: string;
    teacherNip: string;
    passwordHash?: string;
  }>,
  currentDb: SasDatabase
): Promise<void> {
  if (items.length === 0) return;

  const uid = auth.currentUser?.uid || 'system';
  const waliAccounts = currentDb.waliKelasAccounts ?? [];
  const allowedViewerEmails = collectAllViewerEmails(waliAccounts);
  const waliMap = collectWaliEmailsByClass(waliAccounts);
  const waliUsernames = new Set(
    waliAccounts.map((w) => w.username.trim().toLowerCase()).filter(Boolean)
  );
  const itemById = new Map(items.map((item) => [item.subjectId, item]));

  const usernamesToInspect = new Set<string>();
  for (const s of currentDb.subjects) {
    const u = clampStr(s.teacherUsername, 40, '').toLowerCase();
    if (isValidCredentialUsername(u)) usernamesToInspect.add(u);
  }
  for (const item of items) {
    const u = clampStr(item.teacherUsername, 40, '').toLowerCase();
    if (!isValidCredentialUsername(u)) {
      throw new Error(
        `Username untuk mata pelajaran ${item.subjectId} minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).`
      );
    }
    if (u === 'admin' || waliUsernames.has(u)) {
      throw new Error(
        `Username "${u}" tidak boleh sama dengan username Admin atau Wali Kelas.`
      );
    }
    usernamesToInspect.add(u);
  }

  const existingCredsMap = new Map<
    string,
    NonNullable<Awaited<ReturnType<typeof readTeacherCredentialDoc>>>
  >();
  await Promise.all(
    Array.from(usernamesToInspect).map(async (uname) => {
      const cred = await readTeacherCredentialDoc(uname);
      if (cred) existingCredsMap.set(uname, cred);
    })
  );

  const newHashesByUsername = new Map<string, string>();
  const oldUsernamesRemoved = new Set<string>();

  const updatedSubjects = currentDb.subjects.map((s) => {
    const patch = itemById.get(s.id);
    if (!patch) return s;
    const oldUsername = clampStr(s.teacherUsername, 40, '').toLowerCase();
    const nextUsername = clampStr(patch.teacherUsername, 40, oldUsername || `guru_${s.id}`).toLowerCase();
    if (oldUsername && oldUsername !== nextUsername) {
      oldUsernamesRemoved.add(oldUsername);
    }

    let resolvedHash = clampStr(patch.passwordHash, 200, '');
    if (!resolvedHash) {
      resolvedHash =
        newHashesByUsername.get(nextUsername) ||
        existingCredsMap.get(nextUsername)?.passwordHash ||
        (oldUsername ? existingCredsMap.get(oldUsername)?.passwordHash : '') ||
        '';
    }
    if (resolvedHash) {
      newHashesByUsername.set(nextUsername, resolvedHash);
    }

    return {
      ...s,
      teacherUsername: nextUsername,
      teacherEmail: cleanEmail(patch.teacherEmail),
      teacherName: clampStr(patch.teacherName, 100, s.teacherName),
      teacherNip: clampStr(patch.teacherNip, 40, ''),
      hasPassword: Boolean(resolvedHash) || Boolean(s.hasPassword),
    };
  });

  const finalSubjects = updatedSubjects.map((s) => {
    const uname = s.teacherUsername.trim().toLowerCase();
    if (newHashesByUsername.has(uname)) {
      return { ...s, hasPassword: true };
    }
    return s;
  });

  const updatedById = new Map(finalSubjects.map((s) => [s.id, s]));
  const ops: BatchOp[] = [];

  for (const subj of finalSubjects) {
    const isDirectlyEdited = itemById.has(subj.id);
    const uname = subj.teacherUsername.trim().toLowerCase();
    if (!isDirectlyEdited && !newHashesByUsername.has(uname)) continue;
    const safeSubjectId = toFirestoreDocId(subj.id, 'sub');
    ops.push((batch) =>
      batch.set(doc(db, 'subjects', safeSubjectId), {
        name: clampStr(subj.name, 120, 'Mata Pelajaran'),
        group: clampStr(subj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: subj.order,
        teacherUsername: uname,
        teacherEmail: cleanEmail(subj.teacherEmail),
        teacherName: subj.teacherName,
        teacherNip: subj.teacherNip,
        hasPassword: Boolean(subj.hasPassword),
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      })
    );
  }

  const groupedByUsername = new Map<string, { subjectIds: string[]; displayName: string }>();
  for (const subj of finalSubjects) {
    const uname = subj.teacherUsername.trim().toLowerCase();
    if (!isValidCredentialUsername(uname)) continue;
    const safeId = toFirestoreDocId(subj.id, 'sub');
    const entry = groupedByUsername.get(uname) ?? {
      subjectIds: [],
      displayName: subj.teacherName,
    };
    if (!entry.subjectIds.includes(safeId)) {
      entry.subjectIds.push(safeId);
    }
    if (!entry.displayName && subj.teacherName) {
      entry.displayName = subj.teacherName;
    }
    groupedByUsername.set(uname, entry);
  }

  for (const [uname, entry] of groupedByUsername.entries()) {
    const hash = newHashesByUsername.get(uname) || existingCredsMap.get(uname)?.passwordHash || '';
    if (!hash) continue;
    ops.push((batch) =>
      batch.set(doc(db, 'teacherCredentials', uname), {
        username: uname,
        passwordHash: hash,
        subjectIds: entry.subjectIds.slice(0, 40),
        displayName: clampStr(entry.displayName, 100, uname),
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const oldUname of oldUsernamesRemoved) {
    if (!isValidCredentialUsername(oldUname) || groupedByUsername.has(oldUname)) continue;
    ops.push((batch) => batch.delete(doc(db, 'teacherCredentials', oldUname)));
  }

  // Re-sync allowedTeacherEmails on students once and update existing subjectScores for changed subjects
  for (const st of currentDb.students) {
    const safeStudentId = toFirestoreDocId(st.id, 'stu');
    const stPayload = buildStudentPayload(st, finalSubjects, waliMap, currentDb.school.kelas);
    ops.push((batch) => batch.set(doc(db, 'students', safeStudentId), stPayload));

    for (const item of items) {
      if (!st.scores[item.subjectId]) continue;
      const subj = updatedById.get(item.subjectId);
      if (!subj) continue;
      const safeSubjectId = toFirestoreDocId(subj.id, 'sub');
      const scoreId = makeScoreDocId(safeStudentId, safeSubjectId);
      ops.push((batch) =>
        batch.set(doc(db, 'subjectScores', scoreId), {
          studentId: safeStudentId,
          subjectId: safeSubjectId,
          teacherEmail: cleanEmail(subj.teacherEmail),
          allowedWaliEmails: stPayload.allowedWaliEmails,
          scores: clampScoreArray(st.scores[item.subjectId]),
          updatedByUid: uid,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  await commitInChunks(ops, 'subjects');
}

export async function syncBulkTeacherAccountsFirestore(
  subjects: Subject[],
  currentDb: SasDatabase,
  credentialHashesByUsername: Record<string, string> = {}
): Promise<void> {
  const waliAccounts = currentDb.waliKelasAccounts ?? [];
  const allowedViewerEmails = collectAllViewerEmails(waliAccounts);
  const ops: BatchOp[] = [];

  for (const subj of subjects) {
    const safeSubjectId = toFirestoreDocId(subj.id, 'sub');
    const uname = clampStr(subj.teacherUsername, 40, `guru_${safeSubjectId}`).toLowerCase();
    const hasNewHash = Boolean(credentialHashesByUsername[uname]);
    ops.push((batch) =>
      batch.set(doc(db, 'subjects', safeSubjectId), {
        name: clampStr(subj.name, 120, 'Mata Pelajaran'),
        group: clampStr(subj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: subj.order,
        teacherUsername: uname,
        teacherEmail: cleanEmail(subj.teacherEmail),
        teacherName: clampStr(subj.teacherName, 100, ''),
        teacherNip: clampStr(subj.teacherNip, 40, ''),
        hasPassword: hasNewHash || Boolean(subj.hasPassword),
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      })
    );
  }

  const groupedByUsername = new Map<string, { subjectIds: string[]; displayName: string }>();
  for (const subj of subjects) {
    const uname = clampStr(subj.teacherUsername, 40, '').toLowerCase();
    if (!isValidCredentialUsername(uname)) continue;
    const safeSubjectId = toFirestoreDocId(subj.id, 'sub');
    const entry = groupedByUsername.get(uname) ?? {
      subjectIds: [],
      displayName: subj.teacherName,
    };
    if (!entry.subjectIds.includes(safeSubjectId)) {
      entry.subjectIds.push(safeSubjectId);
    }
    if (!entry.displayName && subj.teacherName) {
      entry.displayName = subj.teacherName;
    }
    groupedByUsername.set(uname, entry);
  }

  for (const [uname, entry] of groupedByUsername.entries()) {
    const passwordHash = clampStr(credentialHashesByUsername[uname], 200, '');
    if (!passwordHash) continue;
    ops.push((batch) =>
      batch.set(doc(db, 'teacherCredentials', uname), {
        username: uname,
        passwordHash,
        subjectIds: entry.subjectIds.slice(0, 40),
        displayName: clampStr(entry.displayName, 100, uname),
        updatedAt: serverTimestamp(),
      })
    );
  }

  if (ops.length > 0) {
    await commitInChunks(ops, 'teacherCredentials');
  }
}

async function readWaliCredentialDoc(username: string): Promise<{
  passwordHash: string;
  classNames: string[];
  displayName: string;
} | null> {
  if (!isValidCredentialUsername(username)) return null;
  try {
    const snap = await getDoc(doc(db, 'waliKelasCredentials', username));
    if (!snap.exists()) return null;
    const data = snap.data();
    const passwordHash = clampStr(data.passwordHash, 200, '');
    if (!passwordHash) return null;
    const classNames = Array.isArray(data.classNames)
      ? data.classNames.map((c) => clampStr(c, 30, '')).filter(Boolean)
      : [];
    return {
      passwordHash,
      classNames,
      displayName: clampStr(data.displayName, 100, ''),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `waliKelasCredentials/${username}`);
  }
}

export async function saveWaliAccountFirestore(
  className: string,
  payload: {
    tahunPelajaran?: string;
    username: string;
    waliEmail?: string;
    fullName: string;
    nip: string;
    hasPassword?: boolean;
    passwordHash?: string;
  },
  currentDb: SasDatabase
): Promise<void> {
  const uid = auth.currentUser?.uid || 'system';
  const cleanClassName = clampStr(className, 30, className);
  const targetTahun = clampStr(
    normalizeTahunPelajaran(payload.tahunPelajaran || currentDb.school.tahunPelajaran),
    20,
    ''
  );
  const canonicalWaliId = makeWaliAccountDocId(cleanClassName, targetTahun);
  const nextEmail = cleanEmail(payload.waliEmail);
  const existingAccounts = [...(currentDb.waliKelasAccounts ?? [])];
  const matchingExisting = existingAccounts.filter((w) =>
    isExactWaliAccountForYear(w, cleanClassName, targetTahun)
  );
  const primaryExisting = matchingExisting[0];

  const oldUsername = primaryExisting
    ? clampStr(primaryExisting.username, 40, '').toLowerCase()
    : '';
  const nextUsername = clampStr(payload.username, 40, canonicalWaliId).toLowerCase();
  if (!isValidCredentialUsername(nextUsername)) {
    throw new Error(
      'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).'
    );
  }
  if (
    nextUsername === 'admin' ||
    currentDb.subjects.some((s) => s.teacherUsername.trim().toLowerCase() === nextUsername)
  ) {
    throw new Error('Username tidak boleh sama dengan username Admin atau akun Guru Mapel.');
  }

  let resolvedPasswordHash = clampStr(payload.passwordHash, 200, '');
  let existingOldCred: Awaited<ReturnType<typeof readWaliCredentialDoc>> = null;

  if (oldUsername && oldUsername !== nextUsername) {
    existingOldCred = await readWaliCredentialDoc(oldUsername);
  }
  if (!resolvedPasswordHash) {
    const existingNewCred = await readWaliCredentialDoc(nextUsername);
    if (existingNewCred?.passwordHash) {
      resolvedPasswordHash = existingNewCred.passwordHash;
    } else if (existingOldCred?.passwordHash) {
      resolvedPasswordHash = existingOldCred.passwordHash;
    }
  }

  const nextHasPassword =
    Boolean(resolvedPasswordHash) ||
    (typeof payload.hasPassword === 'boolean'
      ? payload.hasPassword
      : Boolean(primaryExisting?.hasPassword));

  const targetDocId = toFirestoreDocId(primaryExisting?.id || canonicalWaliId, 'wali');
  const nextRecord: WaliKelasAccount = {
    id: targetDocId,
    className: cleanClassName,
    ...(targetTahun ? { tahunPelajaran: targetTahun } : {}),
    username: nextUsername,
    waliEmail: nextEmail,
    fullName: clampStr(payload.fullName, 100, `Wali Kelas ${cleanClassName}`),
    nip: clampStr(payload.nip, 40, ''),
    hasPassword: nextHasPassword,
  };

  const mergedAccounts = existingAccounts.filter(
    (w) => !isExactWaliAccountForYear(w, cleanClassName, targetTahun)
  );
  mergedAccounts.push(nextRecord);

  const waliMap = collectWaliEmailsByClass(mergedAccounts);
  const allowedViewerEmails = collectAllViewerEmails(mergedAccounts);

  const ops: BatchOp[] = [];

  // Clean up any duplicate docs for the exact same (class, tahunPelajaran) if present
  for (const dup of matchingExisting.slice(1)) {
    const dupId = toFirestoreDocId(dup.id, 'wali');
    if (dupId !== targetDocId) {
      ops.push((batch) => batch.delete(doc(db, 'waliKelasAccounts', dupId)));
    }
  }

  const targetClassId = makeClassDocId(cleanClassName);
  const classStudentCount = currentDb.students.filter(
    (s) => (s.kelas || currentDb.school.kelas || '').trim().toLowerCase() === cleanClassName.toLowerCase()
  ).length;

  ops.push((batch) =>
    batch.set(
      doc(db, 'classes', targetClassId),
      buildSchoolClassPayload(cleanClassName, classStudentCount, nextRecord)
    )
  );

  ops.push((batch) =>
    batch.set(doc(db, 'waliKelasAccounts', targetDocId), {
      schoolId: 'school',
      classId: targetClassId,
      className: nextRecord.className,
      ...(targetTahun ? { tahunPelajaran: targetTahun } : {}),
      username: nextRecord.username,
      waliEmail: nextEmail,
      fullName: nextRecord.fullName,
      nip: nextRecord.nip,
      hasPassword: nextHasPassword,
      updatedAt: serverTimestamp(),
    })
  );

  ops.push((batch) =>
    batch.set(
      doc(db, 'waliKelasAccounts', targetDocId, 'classLinks', targetClassId),
      buildWaliClassLinkPayload(nextRecord, targetDocId, targetClassId)
    )
  );

  // Sync hashed credential record for cross-device username/password login
  const classesForNextUsername = Array.from(
    new Set(
      mergedAccounts
        .filter((w) => w.username.trim().toLowerCase() === nextUsername)
        .map((w) => clampStr(w.className, 30, ''))
        .filter(Boolean)
    )
  )
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 20);

  if (resolvedPasswordHash && classesForNextUsername.length > 0) {
    ops.push((batch) =>
      batch.set(doc(db, 'waliKelasCredentials', nextUsername), {
        username: nextUsername,
        passwordHash: resolvedPasswordHash,
        classNames: classesForNextUsername,
        displayName: nextRecord.fullName,
        updatedAt: serverTimestamp(),
      })
    );
  }

  // Clean up or update previous username credential doc if username was renamed
  if (oldUsername && oldUsername !== nextUsername && isValidCredentialUsername(oldUsername)) {
    const remainingOldAccounts = mergedAccounts.filter(
      (w) => w.username.trim().toLowerCase() === oldUsername
    );
    const remainingOldClasses = Array.from(
      new Set(remainingOldAccounts.map((w) => clampStr(w.className, 30, '')).filter(Boolean))
    )
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 20);

    if (remainingOldClasses.length === 0) {
      ops.push((batch) => batch.delete(doc(db, 'waliKelasCredentials', oldUsername)));
    } else if (existingOldCred?.passwordHash) {
      ops.push((batch) =>
        batch.set(doc(db, 'waliKelasCredentials', oldUsername), {
          username: oldUsername,
          passwordHash: existingOldCred.passwordHash,
          classNames: remainingOldClasses,
          displayName: clampStr(
            remainingOldAccounts[0]?.fullName,
            100,
            existingOldCred.displayName || oldUsername
          ),
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // Ensure class and default wali info are persisted in school settings
  const nextClasses = Array.from(
    new Set([...(currentDb.school.classes ?? [currentDb.school.kelas]), cleanClassName].filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));
  const isDefaultSchoolClass =
    cleanClassName.toLowerCase() === (currentDb.school.kelas || '').trim().toLowerCase() &&
    (!targetTahun ||
      targetTahun === normalizeTahunPelajaran(currentDb.school.tahunPelajaran));
  const nextSchool: SchoolConfig = {
    ...currentDb.school,
    classes: nextClasses,
    ...(isDefaultSchoolClass
      ? {
          waliKelasNama: nextRecord.fullName,
          waliKelasNip: nextRecord.nip,
        }
      : {}),
  };
  ops.push((batch) =>
    batch.set(doc(db, 'settings', 'school'), buildSchoolPayload(nextSchool, currentDb.printOptions))
  );

  // Update subjects allowedViewerEmails so wali kelas can read subjects
  for (const subj of currentDb.subjects) {
    ops.push((batch) =>
      batch.set(doc(db, 'subjects', toFirestoreDocId(subj.id, 'sub')), {
        schoolId: 'school',
        name: clampStr(subj.name, 120, 'Mata Pelajaran'),
        group: clampStr(subj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: subj.order,
        teacherUsername: clampStr(subj.teacherUsername, 40, `guru_${subj.id}`).toLowerCase(),
        teacherEmail: cleanEmail(subj.teacherEmail),
        teacherName: clampStr(subj.teacherName, 100, ''),
        teacherNip: clampStr(subj.teacherNip, 40, ''),
        hasPassword: Boolean(subj.hasPassword),
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      })
    );
  }

  // Update allowedWaliEmails on matching class students & scores (both nested & legacy)
  const waliByClass = collectWaliByClassMap(mergedAccounts);
  const subjectById = new Map(currentDb.subjects.map((s) => [s.id, s]));
  for (const st of currentDb.students) {
    if ((st.kelas || currentDb.school.kelas || '').trim().toLowerCase() !== cleanClassName.toLowerCase()) {
      continue;
    }
    const safeStudentId = toFirestoreDocId(st.id, 'stu');
    const stPayload = buildStudentPayload(
      st,
      currentDb.subjects,
      waliMap,
      currentDb.school.kelas,
      undefined,
      waliByClass
    );
    ops.push((batch) => batch.set(doc(db, 'students', safeStudentId), stPayload));

    for (const subId of collectStudentSubjectKeys(st)) {
      const safeSubId = toFirestoreDocId(subId, 'sub');
      const subj = subjectById.get(subId);
      if (!subj) continue;
      const docData = buildSubjectScoreDocData(
        safeStudentId,
        subId,
        subj,
        stPayload.allowedWaliEmails,
        st,
        uid,
        targetClassId
      );
      if (docData.scores.length === 0 && docData.finalScore === undefined && !docData.competencyNote) {
        continue;
      }
      const scoreId = makeScoreDocId(safeStudentId, subId);
      ops.push((batch) =>
        batch.set(doc(db, 'students', safeStudentId, 'subjectRecords', safeSubId), docData)
      );
      ops.push((batch) => batch.set(doc(db, 'subjectScores', scoreId), docData));
    }
  }

  await commitInChunks(ops, `waliKelasAccounts/${targetDocId}`);
}

export async function saveAllWaliAccountsFirestore(
  items: Array<{
    className: string;
    tahunPelajaran?: string;
    username: string;
    waliEmail?: string;
    fullName: string;
    nip: string;
    passwordHash?: string;
  }>,
  currentDb: SasDatabase
): Promise<void> {
  if (items.length === 0) return;

  const uid = auth.currentUser?.uid || 'system';
  const defaultSchoolYear = normalizeTahunPelajaran(currentDb.school.tahunPelajaran);
  const subjectUsernames = new Set(
    currentDb.subjects.map((s) => s.teacherUsername.trim().toLowerCase()).filter(Boolean)
  );
  const existingAccounts = [...(currentDb.waliKelasAccounts ?? [])];
  const existingByKey = new Map<string, WaliKelasAccount[]>();
  for (const acc of existingAccounts) {
    const key = makeWaliAccountYearKey(acc.className, acc.tahunPelajaran);
    const list = existingByKey.get(key) ?? [];
    list.push(acc);
    existingByKey.set(key, list);
  }

  // Collect unique usernames involved (both old & new) to fetch existing credential hashes
  const usernamesToInspect = new Set<string>();
  for (const acc of existingAccounts) {
    const u = clampStr(acc.username, 40, '').toLowerCase();
    if (isValidCredentialUsername(u)) usernamesToInspect.add(u);
  }
  for (const item of items) {
    const u = clampStr(item.username, 40, '').toLowerCase();
    if (!isValidCredentialUsername(u)) {
      throw new Error(
        `Username untuk kelas ${item.className} minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).`
      );
    }
    if (u === 'admin' || subjectUsernames.has(u)) {
      throw new Error(
        `Username "${u}" pada kelas ${item.className} tidak boleh sama dengan username Admin atau Guru Mapel.`
      );
    }
    usernamesToInspect.add(u);
  }

  const existingCredsMap = new Map<
    string,
    NonNullable<Awaited<ReturnType<typeof readWaliCredentialDoc>>>
  >();
  await Promise.all(
    Array.from(usernamesToInspect).map(async (uname) => {
      const cred = await readWaliCredentialDoc(uname);
      if (cred) existingCredsMap.set(uname, cred);
    })
  );

  const ops: BatchOp[] = [];
  const mergedMap = new Map<string, WaliKelasAccount>();
  for (const acc of existingAccounts) {
    const key = makeWaliAccountYearKey(acc.className, acc.tahunPelajaran);
    if (!mergedMap.has(key)) {
      mergedMap.set(key, acc);
    }
  }

  const newHashesByUsername = new Map<string, string>();
  const oldUsernamesRemoved = new Set<string>();

  for (const item of items) {
    const cleanClass = clampStr(item.className, 30, item.className);
    const targetTahun = clampStr(
      normalizeTahunPelajaran(item.tahunPelajaran || defaultSchoolYear),
      20,
      ''
    );
    const key = makeWaliAccountYearKey(cleanClass, targetTahun);
    const existingList = existingByKey.get(key) ?? [];
    const primaryExisting = existingList[0];
    const targetDocId = toFirestoreDocId(
      primaryExisting?.id || makeWaliAccountDocId(cleanClass, targetTahun),
      'wali'
    );
    const oldUsername = primaryExisting
      ? clampStr(primaryExisting.username, 40, '').toLowerCase()
      : '';
    const nextUsername = clampStr(item.username, 40, targetDocId).toLowerCase();

    if (oldUsername && oldUsername !== nextUsername) {
      oldUsernamesRemoved.add(oldUsername);
    }

    let resolvedHash = clampStr(item.passwordHash, 200, '');
    if (!resolvedHash) {
      resolvedHash =
        newHashesByUsername.get(nextUsername) ||
        existingCredsMap.get(nextUsername)?.passwordHash ||
        (oldUsername ? existingCredsMap.get(oldUsername)?.passwordHash : '') ||
        '';
    }
    if (resolvedHash) {
      newHashesByUsername.set(nextUsername, resolvedHash);
    }

    for (const dup of existingList.slice(1)) {
      const dupId = toFirestoreDocId(dup.id, 'wali');
      if (dupId !== targetDocId) {
        ops.push((batch) => batch.delete(doc(db, 'waliKelasAccounts', dupId)));
      }
    }

    const nextRecord: WaliKelasAccount = {
      id: targetDocId,
      className: cleanClass,
      ...(targetTahun ? { tahunPelajaran: targetTahun } : {}),
      username: nextUsername,
      waliEmail: cleanEmail(item.waliEmail),
      fullName: clampStr(item.fullName, 100, `Wali Kelas ${cleanClass}`),
      nip: clampStr(item.nip, 40, ''),
      hasPassword: Boolean(resolvedHash) || Boolean(primaryExisting?.hasPassword),
    };
    mergedMap.set(key, nextRecord);

    const itemClassId = makeClassDocId(cleanClass);
    const itemStudentCount = currentDb.students.filter(
      (s) => (s.kelas || currentDb.school.kelas || '').trim().toLowerCase() === cleanClass.toLowerCase()
    ).length;

    ops.push((batch) =>
      batch.set(
        doc(db, 'classes', itemClassId),
        buildSchoolClassPayload(cleanClass, itemStudentCount, nextRecord)
      )
    );

    ops.push((batch) =>
      batch.set(doc(db, 'waliKelasAccounts', targetDocId), {
        schoolId: 'school',
        classId: itemClassId,
        className: nextRecord.className,
        ...(targetTahun ? { tahunPelajaran: targetTahun } : {}),
        username: nextRecord.username,
        waliEmail: nextRecord.waliEmail ?? '',
        fullName: nextRecord.fullName,
        nip: nextRecord.nip,
        hasPassword: Boolean(nextRecord.hasPassword),
        updatedAt: serverTimestamp(),
      })
    );

    ops.push((batch) =>
      batch.set(
        doc(db, 'waliKelasAccounts', targetDocId, 'classLinks', itemClassId),
        buildWaliClassLinkPayload(nextRecord, targetDocId, itemClassId)
      )
    );
  }

  const mergedAccounts = Array.from(mergedMap.values());
  const groupedByUsername = new Map<string, { classNames: string[]; displayName: string }>();
  for (const acc of mergedAccounts) {
    if (!isValidCredentialUsername(acc.username)) continue;
    const entry = groupedByUsername.get(acc.username) ?? {
      classNames: [],
      displayName: acc.fullName,
    };
    if (!entry.classNames.includes(acc.className)) {
      entry.classNames.push(acc.className);
    }
    if (!entry.displayName && acc.fullName) {
      entry.displayName = acc.fullName;
    }
    groupedByUsername.set(acc.username, entry);
  }

  for (const [uname, entry] of groupedByUsername.entries()) {
    const hash =
      newHashesByUsername.get(uname) || existingCredsMap.get(uname)?.passwordHash || '';
    if (!hash) continue;
    const sortedClasses = [...entry.classNames].sort((a, b) => a.localeCompare(b)).slice(0, 20);
    ops.push((batch) =>
      batch.set(doc(db, 'waliKelasCredentials', uname), {
        username: uname,
        passwordHash: hash,
        classNames: sortedClasses,
        displayName: clampStr(entry.displayName, 100, `Wali Kelas ${sortedClasses.join(', ')}`),
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const oldUname of oldUsernamesRemoved) {
    if (!isValidCredentialUsername(oldUname) || groupedByUsername.has(oldUname)) continue;
    ops.push((batch) => batch.delete(doc(db, 'waliKelasCredentials', oldUname)));
  }

  // Sync school classes and default class wali info (for current school academic year)
  const defaultClassKey = (currentDb.school.kelas || '').trim().toLowerCase();
  const defaultWali =
    mergedMap.get(makeWaliAccountYearKey(defaultClassKey, defaultSchoolYear)) ??
    mergedMap.get(makeWaliAccountYearKey(defaultClassKey, ''));
  const nextClasses = Array.from(
    new Set([
      ...(currentDb.school.classes ?? [currentDb.school.kelas]),
      ...mergedAccounts.map((w) => w.className),
    ].filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));

  const nextSchool: SchoolConfig = {
    ...currentDb.school,
    classes: nextClasses,
    ...(defaultWali
      ? {
          waliKelasNama: defaultWali.fullName,
          waliKelasNip: defaultWali.nip,
        }
      : {}),
  };
  ops.push((batch) =>
    batch.set(doc(db, 'settings', 'school'), buildSchoolPayload(nextSchool, currentDb.printOptions))
  );

  // Sync allowedViewerEmails on subjects
  const waliMap = collectWaliEmailsByClass(mergedAccounts);
  const allowedViewerEmails = collectAllViewerEmails(mergedAccounts);
  for (const subj of currentDb.subjects) {
    ops.push((batch) =>
      batch.set(doc(db, 'subjects', toFirestoreDocId(subj.id, 'sub')), {
        name: clampStr(subj.name, 120, 'Mata Pelajaran'),
        group: clampStr(subj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: subj.order,
        teacherUsername: clampStr(subj.teacherUsername, 40, `guru_${subj.id}`).toLowerCase(),
        teacherEmail: cleanEmail(subj.teacherEmail),
        teacherName: clampStr(subj.teacherName, 100, ''),
        teacherNip: clampStr(subj.teacherNip, 40, ''),
        hasPassword: Boolean(subj.hasPassword),
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      })
    );
  }

  // Sync allowedWaliEmails on students & subjectScores (+ nested subjectRecords)
  const waliByClass = collectWaliByClassMap(mergedAccounts);
  const subjectById = new Map(currentDb.subjects.map((s) => [s.id, s]));
  for (const st of currentDb.students) {
    const safeStudentId = toFirestoreDocId(st.id, 'stu');
    const stPayload = buildStudentPayload(
      st,
      currentDb.subjects,
      waliMap,
      currentDb.school.kelas,
      undefined,
      waliByClass
    );
    ops.push((batch) => batch.set(doc(db, 'students', safeStudentId), stPayload));

    for (const subId of collectStudentSubjectKeys(st)) {
      const safeSubId = toFirestoreDocId(subId, 'sub');
      const subj = subjectById.get(subId);
      if (!subj) continue;
      const docData = buildSubjectScoreDocData(
        safeStudentId,
        subId,
        subj,
        stPayload.allowedWaliEmails,
        st,
        uid,
        stPayload.classId
      );
      if (docData.scores.length === 0 && docData.finalScore === undefined && !docData.competencyNote) {
        continue;
      }
      const scoreId = makeScoreDocId(safeStudentId, subId);
      ops.push((batch) =>
        batch.set(doc(db, 'students', safeStudentId, 'subjectRecords', safeSubId), docData)
      );
      ops.push((batch) => batch.set(doc(db, 'subjectScores', scoreId), docData));
    }
  }

  await commitInChunks(ops, 'waliKelasAccounts');
}

export async function syncBulkWaliAccountsFirestore(
  accounts: WaliKelasAccount[],
  currentDb: SasDatabase,
  credentialHashesByUsername: Record<string, string> = {}
): Promise<void> {
  const uid = auth.currentUser?.uid || 'system';
  const defaultSchoolYear = normalizeTahunPelajaran(currentDb.school.tahunPelajaran);
  const existingByKey = new Map(
    (currentDb.waliKelasAccounts ?? []).map((w) => [
      makeWaliAccountYearKey(w.className, w.tahunPelajaran),
      w,
    ])
  );
  const updatedRecords: WaliKelasAccount[] = accounts.map((acc) => {
    const targetTahun = clampStr(
      normalizeTahunPelajaran(acc.tahunPelajaran || defaultSchoolYear),
      20,
      ''
    );
    const existing = existingByKey.get(makeWaliAccountYearKey(acc.className, targetTahun));
    const docId = toFirestoreDocId(
      existing?.id || makeWaliAccountDocId(acc.className, targetTahun),
      'wali'
    );
    const uname = clampStr(acc.username, 40, docId).toLowerCase();
    const hasNewHash = Boolean(credentialHashesByUsername[uname]);
    return {
      id: docId,
      className: clampStr(acc.className, 30, acc.className),
      ...(targetTahun ? { tahunPelajaran: targetTahun } : {}),
      username: uname,
      waliEmail: cleanEmail(existing?.waliEmail || acc.waliEmail),
      fullName: clampStr(existing?.fullName || acc.fullName, 100, `Wali Kelas ${acc.className}`),
      nip: clampStr(existing?.nip ?? acc.nip, 40, ''),
      hasPassword: hasNewHash || Boolean(acc.hasPassword) || Boolean(existing?.hasPassword),
    };
  });

  // Preserve accounts from other academic years when calculating credentials & access lists
  const mergedMap = new Map<string, WaliKelasAccount>(existingByKey);
  for (const rec of updatedRecords) {
    mergedMap.set(makeWaliAccountYearKey(rec.className, rec.tahunPelajaran), rec);
  }
  const mergedAccounts = Array.from(mergedMap.values());

  const ops: BatchOp[] = [];
  for (const acc of updatedRecords) {
    const classId = makeClassDocId(acc.className);
    ops.push((batch) => {
      batch.set(doc(db, 'waliKelasAccounts', acc.id), {
        schoolId: 'school',
        classId,
        className: acc.className,
        ...(acc.tahunPelajaran ? { tahunPelajaran: acc.tahunPelajaran } : {}),
        username: acc.username,
        waliEmail: acc.waliEmail ?? '',
        fullName: acc.fullName,
        nip: acc.nip,
        hasPassword: Boolean(acc.hasPassword),
        updatedAt: serverTimestamp(),
      });
    });
    ops.push((batch) => {
      batch.set(
        doc(db, 'waliKelasAccounts', acc.id, 'classLinks', classId),
        buildWaliClassLinkPayload(acc, acc.id, classId)
      );
    });
  }

  const groupedByUsername = new Map<string, { classNames: string[]; displayName: string }>();
  for (const acc of mergedAccounts) {
    if (!isValidCredentialUsername(acc.username)) continue;
    const entry = groupedByUsername.get(acc.username) ?? {
      classNames: [],
      displayName: acc.fullName,
    };
    if (!entry.classNames.includes(acc.className)) {
      entry.classNames.push(acc.className);
    }
    if (!entry.displayName && acc.fullName) {
      entry.displayName = acc.fullName;
    }
    groupedByUsername.set(acc.username, entry);
  }

  for (const [uname, entry] of groupedByUsername.entries()) {
    const passwordHash = clampStr(credentialHashesByUsername[uname], 200, '');
    if (!passwordHash) continue;
    const sortedClasses = [...entry.classNames]
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 20);
    ops.push((batch) =>
      batch.set(doc(db, 'waliKelasCredentials', uname), {
        username: uname,
        passwordHash,
        classNames: sortedClasses,
        displayName: clampStr(entry.displayName, 100, `Wali Kelas ${sortedClasses.join(', ')}`),
        updatedAt: serverTimestamp(),
      })
    );
  }

  // Sync school classes and student/subject access lists
  const waliMap = collectWaliEmailsByClass(mergedAccounts);
  const waliByClass = collectWaliByClassMap(mergedAccounts);
  const allowedViewerEmails = collectAllViewerEmails(mergedAccounts);
  const nextClasses = Array.from(
    new Set([
      ...(currentDb.school.classes ?? [currentDb.school.kelas]),
      ...mergedAccounts.map((w) => w.className),
    ].filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));
  ops.push((batch) =>
    batch.set(
      doc(db, 'settings', 'school'),
      buildSchoolPayload({ ...currentDb.school, classes: nextClasses }, currentDb.printOptions)
    )
  );
  const studentCounts = new Map<string, number>();
  for (const st of currentDb.students) {
    const k = clampStr(st.kelas, 30, currentDb.school.kelas || 'X-1').toLowerCase();
    studentCounts.set(k, (studentCounts.get(k) ?? 0) + 1);
  }
  for (const cls of nextClasses) {
    const classId = makeClassDocId(cls);
    const matchedWali = waliByClass.get(cls.toLowerCase());
    ops.push((batch) =>
      batch.set(
        doc(db, 'classes', classId),
        buildSchoolClassPayload(cls, studentCounts.get(cls.toLowerCase()) ?? 0, matchedWali)
      )
    );
  }
  for (const subj of currentDb.subjects) {
    ops.push((batch) =>
      batch.set(doc(db, 'subjects', toFirestoreDocId(subj.id, 'sub')), {
        schoolId: 'school',
        name: clampStr(subj.name, 120, 'Mata Pelajaran'),
        group: clampStr(subj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: subj.order,
        teacherUsername: clampStr(subj.teacherUsername, 40, `guru_${subj.id}`).toLowerCase(),
        teacherEmail: cleanEmail(subj.teacherEmail),
        teacherName: clampStr(subj.teacherName, 100, ''),
        teacherNip: clampStr(subj.teacherNip, 40, ''),
        hasPassword: Boolean(subj.hasPassword),
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      })
    );
  }
  const subjectById = buildResolvedSubjectMap(currentDb.subjects);
  for (const st of currentDb.students) {
    const safeStudentId = toFirestoreDocId(st.id, 'stu');
    const stPayload = buildStudentPayload(
      st,
      currentDb.subjects,
      waliMap,
      currentDb.school.kelas,
      undefined,
      waliByClass
    );
    ops.push((batch) => batch.set(doc(db, 'students', safeStudentId), stPayload));
    for (const subId of collectStudentSubjectKeys(st)) {
      const safeSubId = toFirestoreDocId(subId, 'sub');
      const subj = getSubjectOrFallback(subjectById, subId);
      const docData = buildSubjectScoreDocData(
        safeStudentId,
        subId,
        subj,
        stPayload.allowedWaliEmails,
        st,
        uid,
        stPayload.classId
      );
      if (docData.scores.length === 0 && docData.finalScore === undefined && !docData.competencyNote) {
        continue;
      }
      const scoreId = makeScoreDocId(safeStudentId, subId);
      ops.push((batch) =>
        batch.set(doc(db, 'students', safeStudentId, 'subjectRecords', safeSubId), docData)
      );
      ops.push((batch) => batch.set(doc(db, 'subjectScores', scoreId), docData));
    }
  }

  if (ops.length > 0) {
    await commitInChunks(ops, 'waliKelasAccounts');
  }
}

const createdScoreDocIds = new Set<string>();

export async function saveStudentSubjectScoreFirestore(
  studentId: string,
  subjectId: string,
  scores: number[],
  currentDb: SasDatabase
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login ke Firebase.');

  const safeStudentId = toFirestoreDocId(studentId, 'stu');
  const safeSubjectId = toFirestoreDocId(subjectId, 'sub');
  const scoreId = makeScoreDocId(safeStudentId, safeSubjectId);
  const cleanScores = clampScoreArray(scores);

  const student = currentDb.students.find((s) => s.id === studentId);
  const subject = currentDb.subjects.find((s) => s.id === subjectId);
  const waliMap = collectWaliEmailsByClass(currentDb.waliKelasAccounts ?? []);
  const studentClassRaw = student?.kelas || currentDb.school.kelas || 'X-1';
  const studentClass = studentClassRaw.trim().toLowerCase();
  const classId = makeClassDocId(studentClassRaw);
  const fallbackWaliEmails = waliMap.get(studentClass) ?? [];
  const teacherEmail = cleanEmail(subject?.teacherEmail) || cleanEmail(auth.currentUser?.email);

  const scoreRef = doc(db, 'subjectScores', scoreId);
  const nestedRef = doc(db, 'students', safeStudentId, 'subjectRecords', safeSubjectId);
  const hasExistingDoc =
    createdScoreDocIds.has(scoreId) ||
    Boolean(student && Object.prototype.hasOwnProperty.call(student.scores ?? {}, subjectId));

  try {
    if (hasExistingDoc) {
      try {
        const patch = {
          scores: cleanScores,
          updatedByUid: uid,
          updatedAt: serverTimestamp(),
        };
        const batch = writeBatch(db);
        batch.update(scoreRef, patch);
        batch.update(nestedRef, patch);
        await batch.commit();
        createdScoreDocIds.add(scoreId);
        return;
      } catch (updateErr) {
        const code =
          typeof updateErr === 'object' && updateErr !== null && 'code' in updateErr
            ? String((updateErr as { code?: unknown }).code ?? '')
            : '';
        if (!code.includes('not-found')) {
          throw updateErr;
        }
        createdScoreDocIds.delete(scoreId);
      }
    }

    // Read student doc from Firestore so allowedWaliEmails matches Firestore rules exactly
    let resolvedWaliEmails = fallbackWaliEmails;
    const stuSnap = await getDoc(doc(db, 'students', safeStudentId));
    if (stuSnap.exists() && Array.isArray(stuSnap.data().allowedWaliEmails)) {
      resolvedWaliEmails = stuSnap.data().allowedWaliEmails.map(String).slice(0, 10);
    }

    const docPayload = {
      studentId: safeStudentId,
      subjectId: safeSubjectId,
      classId,
      teacherEmail,
      allowedWaliEmails: resolvedWaliEmails,
      scores: cleanScores,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    };
    const batch = writeBatch(db);
    batch.set(scoreRef, docPayload);
    batch.set(nestedRef, docPayload);
    await batch.commit();
    createdScoreDocIds.add(scoreId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `students/${safeStudentId}/subjectRecords/${safeSubjectId}`);
  }
}

export async function batchSaveTeacherScoresFirestore(
  subjectId: string,
  updates: Array<{ studentId: string; scores: number[] }>,
  currentDb: SasDatabase
): Promise<void> {
  const CHUNK_SIZE = 10;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    await Promise.all(
      chunk.map((item) =>
        saveStudentSubjectScoreFirestore(item.studentId, subjectId, item.scores, currentDb)
      )
    );
  }
}

export async function updateWaliStudentNotesFirestore(
  studentId: string,
  payload: {
    attendance: { sakit: number; izin: number; tanpaKeterangan: number };
    catatan: string;
  }
): Promise<void> {
  const safeStudentId = toFirestoreDocId(studentId, 'stu');
  try {
    await updateDoc(doc(db, 'students', safeStudentId), {
      sakit: Math.max(0, Math.min(365, Math.floor(Number(payload.attendance.sakit) || 0))),
      izin: Math.max(0, Math.min(365, Math.floor(Number(payload.attendance.izin) || 0))),
      tanpaKeterangan: Math.max(
        0,
        Math.min(365, Math.floor(Number(payload.attendance.tanpaKeterangan) || 0))
      ),
      catatan: clampStr(payload.catatan, 500, ''),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${safeStudentId}`);
  }
}

export async function resetOrRestoreFirestore(
  targetDb: SasDatabase,
  currentDb: SasDatabase
): Promise<void> {
  const nextIds = new Set(targetDb.students.map((s) => toFirestoreDocId(s.id, 'stu')));
  const nextSubIds = new Set(targetDb.subjects.map((s) => toFirestoreDocId(s.id, 'sub')));

  const ops: BatchOp[] = [];
  for (const oldStu of currentDb.students) {
    const safeStuId = toFirestoreDocId(oldStu.id, 'stu');
    if (!nextIds.has(safeStuId)) {
      ops.push((batch) => batch.delete(doc(db, 'students', safeStuId)));
    }
    for (const oldSub of currentDb.subjects) {
      const safeSubId = toFirestoreDocId(oldSub.id, 'sub');
      if (!nextIds.has(safeStuId) || !nextSubIds.has(safeSubId)) {
        ops.push((batch) =>
          batch.delete(doc(db, 'students', safeStuId, 'subjectRecords', safeSubId))
        );
        ops.push((batch) =>
          batch.delete(doc(db, 'subjectScores', makeScoreDocId(safeStuId, safeSubId)))
        );
      }
    }
  }
  for (const oldSub of currentDb.subjects) {
    const safeSubId = toFirestoreDocId(oldSub.id, 'sub');
    if (!nextSubIds.has(safeSubId)) {
      ops.push((batch) => batch.delete(doc(db, 'subjects', safeSubId)));
    }
  }

  // Always preserve registered Wali Kelas accounts and credentials across reset/restore
  const mergedWaliMap = new Map<string, WaliKelasAccount>();
  for (const acc of currentDb.waliKelasAccounts ?? []) {
    mergedWaliMap.set(acc.className.trim().toLowerCase(), acc);
  }
  for (const acc of targetDb.waliKelasAccounts ?? []) {
    const key = acc.className.trim().toLowerCase();
    const existing = mergedWaliMap.get(key);
    mergedWaliMap.set(key, {
      ...acc,
      id: existing?.id || acc.id || makeWaliAccountDocId(acc.className),
      hasPassword: Boolean(existing?.hasPassword || acc.hasPassword),
    });
  }
  // Always preserve registered Input Rapor accounts across reset/restore
  const mergedInputMap = new Map<string, InputRaporAccount>();
  for (const acc of currentDb.inputRaporAccounts ?? []) {
    mergedInputMap.set(acc.id, acc);
  }
  for (const acc of targetDb.inputRaporAccounts ?? []) {
    const existing = mergedInputMap.get(acc.id);
    mergedInputMap.set(acc.id, {
      ...acc,
      hasPassword: Boolean(existing?.hasPassword || acc.hasPassword),
    });
  }

  const preservedDb: SasDatabase = {
    ...targetDb,
    waliKelasAccounts: Array.from(mergedWaliMap.values()),
    inputRaporAccounts: Array.from(mergedInputMap.values()),
  };

  if (ops.length > 0) {
    await commitInChunks(ops, 'students');
  }
  await writeEntireDatabaseToFirestore(preservedDb);
}

export async function deleteDocSafe(col: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, col, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${col}/${id}`);
  }
}

const EMAIL_ID_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export function subscribeAdminEmailsFirestore(
  onData: (items: AdminEmailAccess[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'adminEmails'),
    (snap) => {
      const items: AdminEmailAccess[] = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            email: cleanEmail(data.email || d.id),
            label: clampStr(data.label, 100, ''),
            addedByEmail: cleanEmail(data.addedByEmail),
          };
        })
        .filter((item) => Boolean(item.email))
        .sort((a, b) => a.email.localeCompare(b.email));
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'adminEmails');
      } catch (wrapped) {
        if (onError) onError(wrapped);
      }
    }
  );
}

export async function addAdminEmailFirestore(emailRaw: string, labelRaw: string): Promise<void> {
  const email = cleanEmail(emailRaw);
  const currentEmail = cleanEmail(auth.currentUser?.email);
  if (!currentEmail) {
    throw new Error('Sesi login Admin belum aktif.');
  }
  if (!EMAIL_ID_REGEX.test(email) || email.length > 120) {
    throw new Error('Masukkan alamat email Google yang valid.');
  }
  if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
    throw new Error('Email ini sudah menjadi Admin Utama.');
  }
  try {
    await setDoc(doc(db, 'adminEmails', email), {
      email,
      label: clampStr(labelRaw, 100, 'Operator / Co-Admin'),
      addedByEmail: currentEmail,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `adminEmails/${email}`);
  }
}

export async function removeAdminEmailFirestore(emailRaw: string): Promise<void> {
  const email = cleanEmail(emailRaw);
  if (!EMAIL_ID_REGEX.test(email)) return;
  try {
    await deleteDoc(doc(db, 'adminEmails', email));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `adminEmails/${email}`);
  }
}

async function readInputRaporCredentialDoc(username: string): Promise<{
  accountId: string;
  passwordHash: string;
  displayName: string;
  active: boolean;
} | null> {
  if (!isValidCredentialUsername(username)) return null;
  try {
    const snap = await getDoc(doc(db, 'inputRaporCredentials', username));
    if (!snap.exists()) return null;
    const data = snap.data();
    const passwordHash = clampStr(data.passwordHash, 200, '');
    if (!passwordHash) return null;
    return {
      accountId: clampStr(data.accountId, 128, ''),
      passwordHash,
      displayName: clampStr(data.displayName, 100, ''),
      active: data.active !== false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `inputRaporCredentials/${username}`);
  }
}

export async function saveInputRaporAccountFirestore(
  payload: {
    id?: string;
    username: string;
    email?: string;
    fullName: string;
    note?: string;
    accountStatus?: PersonalAccountStatus;
    waliClassName?: string;
    active: boolean;
    passwordHash?: string;
  },
  currentDb: SasDatabase
): Promise<InputRaporAccount> {
  const nextUsername = clampStr(payload.username, 40, '').toLowerCase();
  if (!isValidCredentialUsername(nextUsername)) {
    throw new Error(
      'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).'
    );
  }
  const fullName = clampStr(payload.fullName, 100, '');
  if (!fullName) {
    throw new Error('Nama lengkap wajib diisi.');
  }
  const nextEmail = cleanEmail(payload.email);
  if (nextEmail && (!EMAIL_ID_REGEX.test(nextEmail) || nextEmail.length > 120)) {
    throw new Error('Format Email Google tidak valid.');
  }
  if (nextEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
    throw new Error('Email ini sudah menjadi Admin Utama.');
  }

  const existingAccounts = currentDb.inputRaporAccounts ?? [];
  const docId = toFirestoreDocId(
    payload.id || `irap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    'irap'
  );
  const existing = existingAccounts.find((a) => a.id === docId || a.id === payload.id);

  if (
    nextUsername === 'admin' ||
    currentDb.subjects.some((s) => s.teacherUsername.trim().toLowerCase() === nextUsername) ||
    (currentDb.waliKelasAccounts ?? []).some(
      (w) => w.username.trim().toLowerCase() === nextUsername
    ) ||
    existingAccounts.some(
      (a) => a.id !== docId && a.username.trim().toLowerCase() === nextUsername
    )
  ) {
    throw new Error('Username sudah dipakai oleh akun lain. Gunakan username berbeda.');
  }

  if (
    nextEmail &&
    existingAccounts.some((a) => a.id !== docId && cleanEmail(a.email) === nextEmail)
  ) {
    throw new Error('Email Google ini sudah terdaftar pada akun Input Rapor lain.');
  }

  const oldUsername = existing ? clampStr(existing.username, 40, '').toLowerCase() : '';
  const oldEmail = existing ? cleanEmail(existing.email) : '';

  let resolvedHash = clampStr(payload.passwordHash, 200, '');
  if (!resolvedHash && oldUsername) {
    const oldCred = await readInputRaporCredentialDoc(oldUsername);
    if (oldCred?.passwordHash) resolvedHash = oldCred.passwordHash;
  }
  if (!resolvedHash) {
    const newCred = await readInputRaporCredentialDoc(nextUsername);
    if (newCred?.passwordHash) resolvedHash = newCred.passwordHash;
  }
  if (!existing && !resolvedHash) {
    throw new Error('Password wajib diisi minimal 6 karakter saat membuat akun baru.');
  }

  const note = clampStr(payload.note, 160, '');
  const accountStatus =
    normalizePersonalAccountStatus(payload.accountStatus) ??
    normalizePersonalAccountStatus(existing?.accountStatus);
  const rawWaliClass =
    payload.waliClassName !== undefined ? payload.waliClassName : existing?.waliClassName;
  const waliClassName = accountStatus === 'walikelas' ? clampStr(rawWaliClass, 30, '') : '';
  const active = payload.active !== false;
  const hasPassword = Boolean(resolvedHash) || Boolean(existing?.hasPassword);

  const ops: BatchOp[] = [
    (batch) =>
      batch.set(doc(db, 'inputRaporAccounts', docId), {
        schoolId: 'school',
        username: nextUsername,
        email: nextEmail,
        fullName,
        ...(note ? { note } : {}),
        ...(accountStatus ? { accountStatus } : {}),
        ...(waliClassName ? { waliClassName } : {}),
        active,
        hasPassword,
        updatedAt: serverTimestamp(),
      }),
  ];

  if (oldUsername && oldUsername !== nextUsername && isValidCredentialUsername(oldUsername)) {
    ops.push((batch) => batch.delete(doc(db, 'inputRaporCredentials', oldUsername)));
  }
  if (resolvedHash) {
    ops.push((batch) =>
      batch.set(doc(db, 'inputRaporCredentials', nextUsername), {
        accountId: docId,
        username: nextUsername,
        passwordHash: resolvedHash,
        displayName: fullName,
        ...(accountStatus ? { accountStatus } : {}),
        active,
        updatedAt: serverTimestamp(),
      })
    );
  }

  const prevAccountStatus = normalizePersonalAccountStatus(existing?.accountStatus);
  const currentAdminEmail = cleanEmail(auth.currentUser?.email) || BOOTSTRAPPED_ADMIN_EMAIL;

  if (oldEmail && EMAIL_ID_REGEX.test(oldEmail) && (oldEmail !== nextEmail || !active)) {
    ops.push((batch) => batch.delete(doc(db, 'inputRaporAccess', oldEmail)));
  }
  if (
    oldEmail &&
    EMAIL_ID_REGEX.test(oldEmail) &&
    oldEmail !== BOOTSTRAPPED_ADMIN_EMAIL &&
    prevAccountStatus === 'admin' &&
    (oldEmail !== nextEmail || !active || accountStatus !== 'admin')
  ) {
    ops.push((batch) => batch.delete(doc(db, 'adminEmails', oldEmail)));
  }
  if (active && nextEmail && EMAIL_ID_REGEX.test(nextEmail)) {
    ops.push((batch) =>
      batch.set(doc(db, 'inputRaporAccess', nextEmail), {
        email: nextEmail,
        accountId: docId,
        username: nextUsername,
        fullName,
        updatedAt: serverTimestamp(),
      })
    );
    if (accountStatus === 'admin' && nextEmail !== BOOTSTRAPPED_ADMIN_EMAIL) {
      ops.push((batch) =>
        batch.set(doc(db, 'adminEmails', nextEmail), {
          email: nextEmail,
          label: clampStr(`Akun Admin Personal: ${fullName}`, 100, 'Admin Personal'),
          addedByEmail: currentAdminEmail,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  await commitInChunks(ops, `inputRaporAccounts/${docId}`);
  return {
    id: docId,
    username: nextUsername,
    email: nextEmail,
    fullName,
    note,
    ...(accountStatus ? { accountStatus } : {}),
    ...(waliClassName ? { waliClassName } : {}),
    active,
    hasPassword,
  };
}

export async function deleteInputRaporAccountFirestore(
  account: InputRaporAccount
): Promise<void> {
  const docId = toFirestoreDocId(account.id, 'irap');
  const uname = clampStr(account.username, 40, '').toLowerCase();
  const email = cleanEmail(account.email);
  const ops: BatchOp[] = [];

  try {
    const entriesSnap = await getDocs(collection(db, 'inputRaporAccounts', docId, 'raporEntries'));
    for (const d of entriesSnap.docs) {
      ops.push((batch) => batch.delete(d.ref));
    }
  } catch {
    // Proceed deleting parent account even if subcollection query is empty or unavailable
  }

  ops.push((batch) => batch.delete(doc(db, 'inputRaporAccounts', docId)));
  if (isValidCredentialUsername(uname)) {
    ops.push((batch) => batch.delete(doc(db, 'inputRaporCredentials', uname)));
  }
  if (email && EMAIL_ID_REGEX.test(email)) {
    ops.push((batch) => batch.delete(doc(db, 'inputRaporAccess', email)));
    if (
      normalizePersonalAccountStatus(account.accountStatus) === 'admin' &&
      email !== BOOTSTRAPPED_ADMIN_EMAIL
    ) {
      ops.push((batch) => batch.delete(doc(db, 'adminEmails', email)));
    }
  }
  await commitInChunks(ops, `inputRaporAccounts/${docId}`);
}

export interface OneToManySyncSummary {
  subjectsSynced: number;
  classesSynced: number;
  waliLinksSynced: number;
  accountsSynced: number;
  studentsSynced: number;
  scoresSynced: number;
  entriesSynced: number;
  personalPulled: number;
  studentSubjectLinksSynced: number;
  classSubjectLinksSynced: number;
  accountStudentLinksSynced: number;
  waliSubjectLinksSynced: number;
  mergedDb?: SasDatabase;
}

/**
 * Idempotent reconciliation & backfill ensuring ALL application databases are stored
 * as a connected one-to-many AND many-to-many hierarchy across Firestore without losing
 * any existing Cloud or Server personal-account inputs.
 * Pulls ALL newly synced personal-account raporEntries (direct + collectionGroup + server),
 * promotes orphan records into master collections (/settings/school.classes, /subjects,
 * /classes, /students), and updates stale master student/score docs when a personal
 * entry is newer.
 */
export async function syncAndBackfillOneToManyFirestore(
  currentDb: SasDatabase,
  serverSnapshot?: Partial<SasDatabase> | null
): Promise<OneToManySyncSummary> {
  const activeFbUser = auth.currentUser;
  const summary: OneToManySyncSummary = {
    subjectsSynced: 0,
    classesSynced: 0,
    waliLinksSynced: 0,
    accountsSynced: 0,
    studentsSynced: 0,
    scoresSynced: 0,
    entriesSynced: 0,
    personalPulled: 0,
    studentSubjectLinksSynced: 0,
    classSubjectLinksSynced: 0,
    accountStudentLinksSynced: 0,
    waliSubjectLinksSynced: 0,
  };
  if (!activeFbUser || !activeFbUser.emailVerified) {
    return summary;
  }
  const uid = activeFbUser.uid;

  // 1) Read fresh snapshot from Cloud (including collectionGroup raporEntries) so we pull
  //    every newly synced personal-account entry and only write missing/outdated docs.
  const [
    schoolSnap,
    subjectsSnap,
    classesSnap,
    waliSnap,
    inputAccSnap,
    studentsSnap,
    legacyScoresSnap,
    nestedRecordsSnap,
    groupEntriesSnap,
    stuSubLinksSnap,
    clsSubLinksSnap,
    accStuLinksSnap,
    waliSubLinksSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'settings', 'school')).catch(() => null),
    getDocs(query(collection(db, 'subjects'), limit(200))).catch(() => null),
    getDocs(query(collection(db, 'classes'), limit(200))).catch(() => null),
    getDocs(query(collection(db, 'waliKelasAccounts'), limit(200))).catch(() => null),
    getDocs(query(collection(db, 'inputRaporAccounts'), limit(200))).catch(() => null),
    getDocs(query(collection(db, 'students'), limit(1500))).catch(() => null),
    getDocs(query(collection(db, 'subjectScores'), limit(3000))).catch(() => null),
    getDocs(query(collectionGroup(db, 'subjectRecords'), limit(3000))).catch(() => null),
    getDocs(query(collectionGroup(db, 'raporEntries'), limit(1000))).catch((err) => {
      console.warn('Gagal membaca collectionGroup raporEntries saat sinkron:', err);
      return null;
    }),
    getDocs(query(collection(db, 'studentSubjectLinks'), limit(4000))).catch(() => null),
    getDocs(query(collection(db, 'classSubjectLinks'), limit(2000))).catch(() => null),
    getDocs(query(collection(db, 'accountStudentLinks'), limit(3000))).catch(() => null),
    getDocs(query(collection(db, 'waliSubjectLinks'), limit(2000))).catch(() => null),
  ]);

  const existingSubjectDocs = new Map<string, Record<string, unknown>>();
  for (const d of subjectsSnap?.docs ?? []) existingSubjectDocs.set(d.id, d.data());

  const existingClassDocs = new Map<string, Record<string, unknown>>();
  for (const d of classesSnap?.docs ?? []) existingClassDocs.set(d.id, d.data());

  const existingWaliDocs = new Map<string, Record<string, unknown>>();
  for (const d of waliSnap?.docs ?? []) existingWaliDocs.set(d.id, d.data());

  const existingInputAccDocs = new Map<string, Record<string, unknown>>();
  for (const d of inputAccSnap?.docs ?? []) existingInputAccDocs.set(d.id, d.data());

  const existingStudentDocs = new Map<string, Record<string, unknown>>();
  const studentUpdatedMsById = new Map<string, number>();
  for (const d of studentsSnap?.docs ?? []) {
    const data = d.data();
    existingStudentDocs.set(d.id, data);
    studentUpdatedMsById.set(d.id, getDocUpdatedAtMs(data));
  }

  const existingLegacyScoreKeys = new Set<string>();
  const legacyScoreDataByKey = new Map<string, Record<string, unknown>>();
  for (const d of legacyScoresSnap?.docs ?? []) {
    const data = d.data();
    const sid = clampStr(data.studentId, 128, '');
    const subId = clampStr(data.subjectId, 128, '');
    if (sid && subId) {
      const k = `${sid}__${subId}`;
      existingLegacyScoreKeys.add(k);
      legacyScoreDataByKey.set(k, data);
    }
  }

  const existingNestedScoreKeys = new Set<string>();
  const nestedScoreDataByKey = new Map<string, Record<string, unknown>>();
  for (const d of nestedRecordsSnap?.docs ?? []) {
    const data = d.data();
    const sid = clampStr(data.studentId, 128, '');
    const subId = clampStr(data.subjectId, 128, '');
    if (sid && subId) {
      const k = `${sid}__${subId}`;
      existingNestedScoreKeys.add(k);
      nestedScoreDataByKey.set(k, data);
    }
  }

  // Merge accounts from Cloud + Current + Server (never overwrite existing Cloud docs)
  const mergedInputAccountsMap = new Map<string, InputRaporAccount>();
  for (const acc of serverSnapshot?.inputRaporAccounts ?? []) {
    if (acc?.id) mergedInputAccountsMap.set(acc.id, acc);
  }
  for (const acc of currentDb.inputRaporAccounts ?? []) {
    if (acc?.id) mergedInputAccountsMap.set(acc.id, acc);
  }
  for (const [id, data] of existingInputAccDocs.entries()) {
    mergedInputAccountsMap.set(id, parseInputRaporAccountDoc(id, data));
  }
  const mergedInputAccounts = Array.from(mergedInputAccountsMap.values());

  const mergedWaliMap = new Map<string, WaliKelasAccount>();
  for (const w of serverSnapshot?.waliKelasAccounts ?? []) {
    if (w?.className) mergedWaliMap.set(w.className.trim().toLowerCase(), w);
  }
  for (const w of currentDb.waliKelasAccounts ?? []) {
    if (w?.className) mergedWaliMap.set(w.className.trim().toLowerCase(), w);
  }
  for (const [id, data] of existingWaliDocs.entries()) {
    const parsed = parseWaliDoc(id, data);
    if (parsed.className) mergedWaliMap.set(parsed.className.trim().toLowerCase(), parsed);
  }
  const mergedWaliAccounts = Array.from(mergedWaliMap.values());
  const waliEmailsByClass = collectWaliEmailsByClass(mergedWaliAccounts);
  const waliByClass = collectWaliByClassMap(mergedWaliAccounts);

  // Build resolved subjects map including freshly fetched Cloud subject docs
  const freshCloudSubjects = Array.from(existingSubjectDocs.entries()).map(([id, data]) =>
    parseSubjectDoc(id, data)
  );
  const subjectById = buildResolvedSubjectMap([
    ...(serverSnapshot?.subjects ?? []),
    ...currentDb.subjects,
    ...freshCloudSubjects,
  ]);
  const resolvedSubjectsList = Array.from(subjectById.values());

  // Collect existing raporEntries from collectionGroup AND per-account subcollections
  const existingEntryByKey = new Map<string, Record<string, unknown>>();
  for (const d of groupEntriesSnap?.docs ?? []) {
    const data = d.data();
    const accId = clampStr(data.accountId, 128, '');
    const stuId = clampStr(data.studentId, 128, d.id);
    if (accId && stuId) {
      existingEntryByKey.set(`${accId}__${stuId}`, { ...data, accountId: accId, studentId: stuId });
    }
  }
  await Promise.all(
    mergedInputAccounts.map(async (acc) => {
      if (!isValidSafeDocId(acc.id)) return;
      try {
        const snap = await getDocs(
          query(collection(db, 'inputRaporAccounts', acc.id, 'raporEntries'), limit(500))
        );
        for (const d of snap.docs) {
          const data = d.data();
          const stuId = clampStr(data.studentId, 128, d.id);
          const key = `${acc.id}__${stuId}`;
          const prev = existingEntryByKey.get(key);
          if (!prev || getDocUpdatedAtMs(data) >= getDocUpdatedAtMs(prev)) {
            existingEntryByKey.set(key, { ...data, accountId: acc.id, studentId: stuId });
          }
        }
      } catch (err) {
        console.warn(`Gagal menarik raporEntries akun ${acc.username} (${acc.id}):`, err);
      }
    })
  );

  // Merge Students from Current + Fresh Cloud + Server (never drop freshly synced students!)
  const freshScoreMaps = buildScoresByStudentMap(
    Array.from(legacyScoreDataByKey.values()).map((d) => ({ data: () => d })),
    Array.from(nestedScoreDataByKey.values()).map((d) => ({ data: () => d }))
  );
  const mergedStudentsMap = new Map<string, Student>();
  for (const st of currentDb.students) {
    const sid = toFirestoreDocId(st.id, 'stu');
    mergedStudentsMap.set(sid, { ...st, id: sid });
  }
  for (const [sid, data] of existingStudentDocs.entries()) {
    const parsedCloudStu = parseStudentDoc(sid, data, freshScoreMaps);
    const prev = mergedStudentsMap.get(sid);
    if (!prev) {
      mergedStudentsMap.set(sid, parsedCloudStu);
      continue;
    }
    const nextFinal = { ...(prev.finalScores ?? {}), ...(parsedCloudStu.finalScores ?? {}) };
    const nextNotes = { ...(prev.competencyNotes ?? {}), ...(parsedCloudStu.competencyNotes ?? {}) };
    const nextScores = { ...(prev.scores ?? {}), ...(parsedCloudStu.scores ?? {}) };
    mergedStudentsMap.set(sid, {
      ...prev,
      ...parsedCloudStu,
      scores: nextScores,
      ...(Object.keys(nextFinal).length > 0 ? { finalScores: nextFinal } : {}),
      ...(Object.keys(nextNotes).length > 0 ? { competencyNotes: nextNotes } : {}),
      lastInputByAccountId: parsedCloudStu.lastInputByAccountId || prev.lastInputByAccountId,
      lastInputByUsername: parsedCloudStu.lastInputByUsername || prev.lastInputByUsername,
    });
  }
  // Identity lookup to prevent duplicating students when personal accounts sync records
  // created locally with a different temporary ID.
  const studentIdByNisn = new Map<string, string>();
  const studentIdByNameKelas = new Map<string, string>();
  const registerStudentIdentity = (st: Student) => {
    const nisn = clampStr(st.nisn, 30, '').trim();
    if (nisn && nisn !== '-' && !studentIdByNisn.has(nisn)) {
      studentIdByNisn.set(nisn, st.id);
    }
    const normName = clampStr(st.name, 120, '').trim().toUpperCase();
    const normKelas = clampStr(st.kelas, 30, '').trim().toLowerCase();
    if (normName && normKelas) {
      const key = `${normName}__${normKelas}`;
      if (!studentIdByNameKelas.has(key)) studentIdByNameKelas.set(key, st.id);
    }
  };
  for (const st of mergedStudentsMap.values()) {
    registerStudentIdentity(st);
  }
  const serverStudentIdRemap = new Map<string, string>();
  const findCanonicalStudentId = (srvSt: {
    id?: string;
    nisn?: string;
    name?: string;
    kelas?: string;
  }): string | undefined => {
    if (srvSt.id) {
      const safe = toFirestoreDocId(srvSt.id, 'stu');
      if (mergedStudentsMap.has(safe)) return safe;
    }
    const nisn = clampStr(srvSt.nisn, 30, '').trim();
    if (nisn && nisn !== '-' && studentIdByNisn.has(nisn)) {
      return studentIdByNisn.get(nisn);
    }
    const normName = clampStr(srvSt.name, 120, '').trim().toUpperCase();
    const normKelas = clampStr(srvSt.kelas, 30, '').trim().toLowerCase();
    if (normName && normKelas) {
      return studentIdByNameKelas.get(`${normName}__${normKelas}`);
    }
    return undefined;
  };

  for (const srvSt of serverSnapshot?.students ?? []) {
    const rawSid = toFirestoreDocId(srvSt.id, 'stu');
    const canonicalId = findCanonicalStudentId(srvSt);
    if (!canonicalId) {
      const created: Student = { ...srvSt, id: rawSid };
      mergedStudentsMap.set(rawSid, created);
      registerStudentIdentity(created);
      summary.personalPulled += 1;
      continue;
    }
    if (rawSid !== canonicalId) {
      serverStudentIdRemap.set(rawSid, canonicalId);
    }
    const existing = mergedStudentsMap.get(canonicalId)!;
    const isPersonalAttributed = Boolean(srvSt.lastInputByAccountId || srvSt.lastInputByUsername);
    // Merge all non-empty personal-account fields without clobbering existing Cloud data
    const nextFinal = isPersonalAttributed
      ? { ...(existing.finalScores ?? {}), ...(srvSt.finalScores ?? {}) }
      : { ...(srvSt.finalScores ?? {}), ...(existing.finalScores ?? {}) };
    const nextNotes = isPersonalAttributed
      ? { ...(existing.competencyNotes ?? {}), ...(srvSt.competencyNotes ?? {}) }
      : { ...(srvSt.competencyNotes ?? {}), ...(existing.competencyNotes ?? {}) };
    const nextScores = { ...(srvSt.scores ?? {}), ...(existing.scores ?? {}) };
    const nextEnrolled = Array.from(
      new Set([
        ...(existing.enrolledSubjectIds ?? []),
        ...(srvSt.enrolledSubjectIds ?? []),
        ...Object.keys(nextFinal),
        ...Object.keys(nextNotes),
      ])
    ).slice(0, 40);
    const srvAttHasData =
      (srvSt.attendance?.sakit ?? 0) > 0 ||
      (srvSt.attendance?.izin ?? 0) > 0 ||
      (srvSt.attendance?.tanpaKeterangan ?? 0) > 0;
    const existingAttZero =
      (existing.attendance?.sakit ?? 0) === 0 &&
      (existing.attendance?.izin ?? 0) === 0 &&
      (existing.attendance?.tanpaKeterangan ?? 0) === 0;
    const nextAttendance =
      srvAttHasData && (existingAttZero || isPersonalAttributed)
        ? srvSt.attendance
        : existing.attendance;
    const hasNewPersonalData =
      Object.keys(srvSt.finalScores ?? {}).some(
        (k) => existing.finalScores?.[k] !== srvSt.finalScores?.[k]
      ) ||
      Object.keys(srvSt.competencyNotes ?? {}).some(
        (k) => Boolean(srvSt.competencyNotes?.[k]) && existing.competencyNotes?.[k] !== srvSt.competencyNotes?.[k]
      ) ||
      Boolean(srvSt.kokurikuler?.trim() && !existing.kokurikuler?.trim()) ||
      Boolean(srvSt.tanggapanOrangTua?.trim() && !existing.tanggapanOrangTua?.trim()) ||
      Boolean(srvSt.ekstrakurikuler?.length && !existing.ekstrakurikuler?.length) ||
      Boolean(srvSt.catatan?.trim() && !existing.catatan?.trim()) ||
      Boolean(srvAttHasData && existingAttZero) ||
      Boolean(srvSt.lastInputByAccountId && !existing.lastInputByAccountId);
    if (hasNewPersonalData) summary.personalPulled += 1;
    mergedStudentsMap.set(canonicalId, {
      ...srvSt,
      ...existing,
      id: canonicalId,
      enrolledSubjectIds: nextEnrolled,
      scores: nextScores,
      ...(Object.keys(nextFinal).length > 0 ? { finalScores: nextFinal } : {}),
      ...(Object.keys(nextNotes).length > 0 ? { competencyNotes: nextNotes } : {}),
      attendance: nextAttendance,
      catatan: existing.catatan?.trim() ? existing.catatan : srvSt.catatan,
      ...(existing.kokurikuler?.trim() || srvSt.kokurikuler?.trim()
        ? { kokurikuler: existing.kokurikuler?.trim() ? existing.kokurikuler : srvSt.kokurikuler }
        : {}),
      ...(existing.ekstrakurikuler?.length || srvSt.ekstrakurikuler?.length
        ? {
            ekstrakurikuler: existing.ekstrakurikuler?.length
              ? existing.ekstrakurikuler
              : srvSt.ekstrakurikuler,
          }
        : {}),
      ...(existing.tanggapanOrangTua?.trim() || srvSt.tanggapanOrangTua?.trim()
        ? {
            tanggapanOrangTua: existing.tanggapanOrangTua?.trim()
              ? existing.tanggapanOrangTua
              : srvSt.tanggapanOrangTua,
          }
        : {}),
      ...(existing.semester || srvSt.semester ? { semester: existing.semester || srvSt.semester } : {}),
      ...(existing.tahunPelajaran || srvSt.tahunPelajaran
        ? { tahunPelajaran: existing.tahunPelajaran || srvSt.tahunPelajaran }
        : {}),
      lastInputByAccountId: existing.lastInputByAccountId || srvSt.lastInputByAccountId,
      lastInputByUsername: existing.lastInputByUsername || srvSt.lastInputByUsername,
    });
  }

  // Build dual lookup for personal accounts (by doc ID AND lowercase username)
  // so entries/students attributed by username or legacy IDs are never dropped.
  const inputAccById = new Map<string, InputRaporAccount>();
  const inputAccByUsername = new Map<string, InputRaporAccount>();
  const isFallbackInputAccountId = (id: string, uname: string): boolean =>
    !id || (Boolean(uname) && id.toLowerCase() === `irap_${uname}`);
  const registerInputAccount = (a: InputRaporAccount) => {
    const safeId = toFirestoreDocId(a.id, 'irap');
    const normalized = { ...a, id: safeId };
    inputAccById.set(safeId, normalized);
    const uname = clampStr(a.username, 40, '').toLowerCase();
    if (!uname) return;
    const prev = inputAccByUsername.get(uname);
    if (!prev) {
      inputAccByUsername.set(uname, normalized);
      return;
    }
    const prevIsFallback = isFallbackInputAccountId(prev.id, uname);
    const curIsFallback = isFallbackInputAccountId(safeId, uname);
    if (prevIsFallback && !curIsFallback) {
      inputAccByUsername.set(uname, normalized);
    }
  };
  for (const a of mergedInputAccounts) registerInputAccount(a);
  const resolveInputAccount = (
    rawAccountId?: string,
    rawUsername?: string
  ): { canonicalId: string; account: InputRaporAccount } | null => {
    const safeId = rawAccountId ? toFirestoreDocId(rawAccountId, 'irap') : '';
    if (safeId && inputAccById.has(safeId)) {
      return { canonicalId: safeId, account: inputAccById.get(safeId)! };
    }
    const uname = clampStr(rawUsername, 40, '').toLowerCase();
    if (uname && inputAccByUsername.has(uname)) {
      const matched = inputAccByUsername.get(uname)!;
      return { canonicalId: toFirestoreDocId(matched.id, 'irap'), account: matched };
    }
    return null;
  };

  // Merge raporEntries from currentDb + serverSnapshot + direct/collectionGroup Cloud raporEntries
  // keeping newest updatedAt per (canonicalAccountId, canonicalStudentId).
  const candidateByKey = new Map<string, InputRaporEntry>();
  const registerEntry = (entry: InputRaporEntry) => {
    const rawUname = clampStr(entry.accountUsername, 40, '').toLowerCase();
    let resolved = resolveInputAccount(entry.accountId, rawUname);
    // Auto-promote missing personal account referenced by a synced entry so it is persisted
    // to /inputRaporAccounts and never silently dropped in Stage 7.
    if (!resolved && isValidCredentialUsername(rawUname)) {
      const promotedId = toFirestoreDocId(entry.accountId || `irap_${rawUname}`, 'irap');
      const promoted: InputRaporAccount = {
        id: promotedId,
        username: rawUname,
        email: '',
        fullName: clampStr(entry.accountName, 100, rawUname),
        note: 'Dipulihkan otomatis saat sinkronisasi akun personal',
        active: true,
        hasPassword: false,
      };
      mergedInputAccountsMap.set(promotedId, promoted);
      mergedInputAccounts.push(promoted);
      registerInputAccount(promoted);
      resolved = { canonicalId: promotedId, account: promoted };
    }
    const accId = resolved ? resolved.canonicalId : toFirestoreDocId(entry.accountId, 'irap');
    const rawStuId = toFirestoreDocId(entry.studentId, 'stu');
    const mappedByIdentity =
      serverStudentIdRemap.get(rawStuId) ||
      findCanonicalStudentId({
        id: rawStuId,
        nisn: entry.nisn,
        name: entry.studentName,
        kelas: entry.kelas,
      });
    const stuId = mappedByIdentity || rawStuId;
    const key = `${accId}__${stuId}`;
    const normalized: InputRaporEntry = {
      ...entry,
      accountId: accId,
      accountUsername: entry.accountUsername || resolved?.account.username || '',
      accountName: entry.accountName || resolved?.account.fullName || resolved?.account.username || '',
      studentId: stuId,
    };
    const existing = candidateByKey.get(key);
    if (!existing || (normalized.updatedAt ?? '') >= (existing.updatedAt ?? '')) {
      candidateByKey.set(key, normalized);
    }
  };
  for (const e of currentDb.inputRaporEntries ?? []) registerEntry(e);
  for (const e of serverSnapshot?.inputRaporEntries ?? []) registerEntry(e);
  for (const [key, data] of existingEntryByKey.entries()) {
    const parsed = parseInputRaporEntryDoc(key, data);
    if (parsed) registerEntry(parsed);
  }
  const allCandidateEntries: InputRaporEntry[] = Array.from(candidateByKey.values()).sort((a, b) =>
    (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
  );

  // Ensure any subject scores in legacy/nested score mirrors also enrich parent students
  for (const scoreData of [...legacyScoreDataByKey.values(), ...nestedScoreDataByKey.values()]) {
    const sid = clampStr(scoreData.studentId, 128, '');
    const subId = toFirestoreDocId(clampStr(scoreData.subjectId, 128, ''), 'sub');
    const st = sid ? mergedStudentsMap.get(sid) : undefined;
    if (!st || !subId) continue;
    const scoreArr = clampScoreArray(scoreData.scores);
    const finalVal = clampFinalScore(scoreData.finalScore);
    const compNote = clampStr(scoreData.competencyNote, 1000, '');
    if (scoreArr.length > 0 && (!st.scores?.[subId] || st.scores[subId].length === 0)) {
      st.scores = { ...(st.scores ?? {}), [subId]: scoreArr };
    }
    if (finalVal !== undefined && st.finalScores?.[subId] === undefined) {
      st.finalScores = { ...(st.finalScores ?? {}), [subId]: finalVal };
    }
    if (compNote && !st.competencyNotes?.[subId]) {
      st.competencyNotes = { ...(st.competencyNotes ?? {}), [subId]: compNote };
    }
    if (!st.enrolledSubjectIds.includes(subId) && (scoreArr.length > 0 || finalVal !== undefined || compNote)) {
      st.enrolledSubjectIds = [...st.enrolledSubjectIds, subId].slice(0, 40);
    }
  }

  const prevStudentsSnapshotById = new Map<string, string>();
  for (const [sid, st] of mergedStudentsMap.entries()) {
    prevStudentsSnapshotById.set(
      sid,
      JSON.stringify({
        name: st.name,
        nis: st.nis,
        nisn: st.nisn,
        kelas: st.kelas,
        finalScores: st.finalScores ?? {},
        competencyNotes: st.competencyNotes ?? {},
        attendance: st.attendance,
        catatan: st.catatan,
        kokurikuler: st.kokurikuler ?? '',
        ekstrakurikuler: st.ekstrakurikuler ?? [],
        tanggapanOrangTua: st.tanggapanOrangTua ?? '',
      })
    );
  }

  const mergedStudentsList = hydrateStudentsFromInputRaporEntries(
    Array.from(mergedStudentsMap.values()),
    allCandidateEntries,
    studentUpdatedMsById
  );

  // Detect students updated or newly pulled from personal account raporEntries
  const personalUpdatedStudentIds = new Set<string>();
  for (const st of mergedStudentsList) {
    const prevSig = prevStudentsSnapshotById.get(st.id);
    const nextSig = JSON.stringify({
      name: st.name,
      nis: st.nis,
      nisn: st.nisn,
      kelas: st.kelas,
      finalScores: st.finalScores ?? {},
      competencyNotes: st.competencyNotes ?? {},
      attendance: st.attendance,
      catatan: st.catatan,
      kokurikuler: st.kokurikuler ?? '',
      ekstrakurikuler: st.ekstrakurikuler ?? [],
      tanggapanOrangTua: st.tanggapanOrangTua ?? '',
    });
    if (prevSig !== nextSig) {
      personalUpdatedStudentIds.add(st.id);
      summary.personalPulled += 1;
    }
  }

  // Recover missing personal-account attributions from existing accountStudentLinks
  // AND from unambiguous normalized fullName/username matches against master students.
  const normAlpha = (raw: string | undefined) =>
    (raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const accountsWithEntries = new Set<string>();
  for (const e of allCandidateEntries) {
    const resolved = resolveInputAccount(e.accountId, e.accountUsername);
    if (resolved) accountsWithEntries.add(resolved.canonicalId);
  }
  for (const st of mergedStudentsList) {
    if (st.lastInputByAccountId || st.lastInputByUsername) {
      const resolved = resolveInputAccount(st.lastInputByAccountId, st.lastInputByUsername);
      if (resolved) accountsWithEntries.add(resolved.canonicalId);
    }
  }

  const studentIndexById = new Map<string, Student>(mergedStudentsList.map((st) => [st.id, st]));

  // 1) Recover from existing accountStudentLinks junction docs in Firestore
  for (const d of accStuLinksSnap?.docs ?? []) {
    const data = d.data() as Record<string, unknown>;
    const resolved = resolveInputAccount(
      clampStr(data.accountId, 128, ''),
      clampStr(data.accountUsername, 40, '')
    );
    const stuId = toFirestoreDocId(clampStr(data.studentId, 128, ''), 'stu');
    const st = studentIndexById.get(stuId);
    if (!resolved || !st) continue;
    if (!st.lastInputByAccountId && !st.lastInputByUsername) {
      st.lastInputByAccountId = resolved.canonicalId;
      st.lastInputByUsername = resolved.account.username;
      personalUpdatedStudentIds.add(st.id);
      summary.personalPulled += 1;
    }
    accountsWithEntries.add(resolved.canonicalId);
  }

  // 2) For personal accounts that still have 0 entries, match unambiguously (strictly 1 student)
  //    by normalized fullName or username against the master student list.
  const studentsByNormName = new Map<string, Student[]>();
  for (const st of mergedStudentsList) {
    const key = normAlpha(st.name);
    if (!key) continue;
    const list = studentsByNormName.get(key) ?? [];
    list.push(st);
    studentsByNormName.set(key, list);
  }
  for (const acc of mergedInputAccounts) {
    const accId = toFirestoreDocId(acc.id, 'irap');
    if (accountsWithEntries.has(accId)) continue;
    const fullKey = normAlpha(acc.fullName);
    const userKey = normAlpha(acc.username);
    let matchedStudent: Student | undefined;

    if (fullKey.length >= 4) {
      const exactFull = studentsByNormName.get(fullKey) ?? [];
      if (exactFull.length === 1) matchedStudent = exactFull[0];
    }
    if (!matchedStudent && userKey.length >= 5) {
      const exactUser = studentsByNormName.get(userKey) ?? [];
      if (exactUser.length === 1) matchedStudent = exactUser[0];
    }
    if (!matchedStudent && fullKey.length >= 6) {
      const prefixFull = mergedStudentsList.filter((st) => normAlpha(st.name).startsWith(fullKey));
      if (prefixFull.length === 1) matchedStudent = prefixFull[0];
    }
    if (!matchedStudent && userKey.length >= 6) {
      const prefixUser = mergedStudentsList.filter((st) => normAlpha(st.name).startsWith(userKey));
      if (prefixUser.length === 1) matchedStudent = prefixUser[0];
    }
    if (!matchedStudent) continue;

    // Never steal a student already explicitly attributed to another personal account
    if (
      matchedStudent.lastInputByAccountId &&
      toFirestoreDocId(matchedStudent.lastInputByAccountId, 'irap') !== accId
    ) {
      continue;
    }
    matchedStudent.lastInputByAccountId = accId;
    matchedStudent.lastInputByUsername = acc.username;
    accountsWithEntries.add(accId);
    personalUpdatedStudentIds.add(matchedStudent.id);
    summary.personalPulled += 1;
  }

  // Compute complete class list across all sources so master settings/school.classes stays complete
  const existingSchoolData = schoolSnap?.exists()
    ? (schoolSnap.data() as Record<string, unknown>)
    : null;
  const existingSchoolClasses = Array.isArray(existingSchoolData?.classes)
    ? existingSchoolData.classes.map((c) => clampStr(c, 30, '')).filter(Boolean)
    : [];
  const mergedSchoolClassesList = collectUniqueClassNames([
    currentDb.school.kelas,
    ...(currentDb.school.classes ?? []),
    ...existingSchoolClasses,
    ...Array.from(existingClassDocs.values()).map((c) => clampStr(c.name, 30, '')),
    ...(serverSnapshot?.school?.classes ?? []),
    ...mergedWaliAccounts.map((w) => w.className),
    ...mergedStudentsList.map((st) => st.kelas),
    ...allCandidateEntries.map((entry) => entry.kelas),
  ]);
  const existingSchoolClassSet = new Set(existingSchoolClasses.map((c) => c.toLowerCase()));
  const schoolMissingClasses = mergedSchoolClassesList.some(
    (c) => !existingSchoolClassSet.has(c.toLowerCase())
  );

  // Commit in strict parent-first stages so every existsAfter() parent exists
  // AND every batch stays safely below Firestore's 20 existsAfter() lookups-per-batch limit.
  const schoolOps: BatchOp[] = [];
  const subjectOps: BatchOp[] = [];
  const accountOps: BatchOp[] = [];
  const classOps: BatchOp[] = [];
  const waliOps: BatchOp[] = [];
  const waliLinkOps: BatchOp[] = [];
  const studentOps: BatchOp[] = [];
  const scoreOps: BatchOp[] = [];
  const entryOps: BatchOp[] = [];
  const stuSubLinkOps: BatchOp[] = [];
  const clsSubLinkOps: BatchOp[] = [];
  const waliSubLinkOps: BatchOp[] = [];
  const accStuLinkOps: BatchOp[] = [];

  // Stage 0: Ensure /settings/school exists & contains all discovered classes in Data Induk
  if (!schoolSnap?.exists() || schoolMissingClasses) {
    schoolOps.push((batch) =>
      batch.set(
        doc(db, 'settings', 'school'),
        buildSchoolPayload(
          { ...currentDb.school, classes: mergedSchoolClassesList },
          currentDb.printOptions
        )
      )
    );
  }

  // Stage 0b: Backfill any missing /subjects/{subjectId} from server or currentDb into Data Induk
  const allowedViewerEmails = collectAllViewerEmails(mergedWaliAccounts);
  for (const [idx, subj] of [
    ...(serverSnapshot?.subjects ?? []),
    ...currentDb.subjects,
  ].entries()) {
    const subId = toFirestoreDocId(subj.id, 'sub');
    if (!isValidSafeDocId(subId) || existingSubjectDocs.has(subId)) continue;
    existingSubjectDocs.set(subId, { id: subId });
    subjectOps.push((batch) =>
      batch.set(doc(db, 'subjects', subId), {
        schoolId: 'school',
        name: clampStr(subj.name, 120, 'Mata Pelajaran'),
        group: clampStr(subj.group, 120, 'A. Kelompok Mata Pelajaran Umum'),
        order: Number.isFinite(subj.order) ? Math.max(0, Math.min(500, subj.order)) : idx + 1,
        teacherUsername: clampStr(subj.teacherUsername, 40, `guru_${subId}`).toLowerCase(),
        teacherEmail: cleanEmail(subj.teacherEmail),
        teacherName: clampStr(subj.teacherName, 100, ''),
        teacherNip: clampStr(subj.teacherNip, 40, ''),
        hasPassword: Boolean(subj.hasPassword),
        allowedViewerEmails,
        updatedAt: serverTimestamp(),
      })
    );
    summary.subjectsSynced += 1;
  }

  // Stage 1: Backfill any missing InputRaporAccounts from server & mirror Admin personal credentials
  const syncAdminEmail = cleanEmail(auth.currentUser?.email) || BOOTSTRAPPED_ADMIN_EMAIL;
  for (const acc of mergedInputAccounts) {
    const accId = toFirestoreDocId(acc.id, 'irap');
    const uname = clampStr(acc.username, 40, accId).toLowerCase();
    if (!isValidCredentialUsername(uname)) continue;
    const prevDoc = existingInputAccDocs.get(accId);
    const nextEmail = cleanEmail(acc.email);
    const fullName = clampStr(acc.fullName, 100, uname);
    const note = clampStr(acc.note, 160, '');
    const accountStatus = normalizePersonalAccountStatus(acc.accountStatus);
    const waliClassName = accountStatus === 'walikelas' ? clampStr(acc.waliClassName, 30, '') : '';
    const active = acc.active !== false;

    if (!prevDoc || !prevDoc.schoolId) {
      accountOps.push((batch) =>
        batch.set(doc(db, 'inputRaporAccounts', accId), {
          schoolId: 'school',
          username: uname,
          email: nextEmail,
          fullName,
          ...(note ? { note } : {}),
          ...(accountStatus ? { accountStatus } : {}),
          ...(waliClassName ? { waliClassName } : {}),
          active,
          hasPassword: Boolean(acc.hasPassword),
          updatedAt: serverTimestamp(),
        })
      );
      if (active && nextEmail && EMAIL_ID_REGEX.test(nextEmail)) {
        accountOps.push((batch) =>
          batch.set(doc(db, 'inputRaporAccess', nextEmail), {
            email: nextEmail,
            accountId: accId,
            username: uname,
            fullName,
            updatedAt: serverTimestamp(),
          })
        );
      }
      summary.accountsSynced += 1;
    }

    if (active && accountStatus === 'admin') {
      if (nextEmail && EMAIL_ID_REGEX.test(nextEmail) && nextEmail !== BOOTSTRAPPED_ADMIN_EMAIL) {
        accountOps.push((batch) =>
          batch.set(doc(db, 'adminEmails', nextEmail), {
            email: nextEmail,
            label: clampStr(`Akun Admin Personal: ${fullName}`, 100, 'Admin Personal'),
            addedByEmail: syncAdminEmail,
            updatedAt: serverTimestamp(),
          })
        );
      }
      try {
        const credRef = doc(db, 'inputRaporCredentials', uname);
        const credSnap = await getDoc(credRef);
        if (credSnap.exists() && credSnap.data()?.accountStatus !== 'admin') {
          const cd = credSnap.data() as Record<string, unknown>;
          const pwHash = clampStr(cd.passwordHash, 200, '');
          if (pwHash) {
            accountOps.push((batch) =>
              batch.set(credRef, {
                accountId: clampStr(cd.accountId, 128, accId) || accId,
                username: uname,
                passwordHash: pwHash,
                displayName: clampStr(cd.displayName, 100, fullName) || fullName,
                accountStatus: 'admin',
                active: cd.active !== false,
                updatedAt: serverTimestamp(),
              })
            );
          }
        }
      } catch {
        // Ignore transient credential read failure during backfill
      }
    }
  }

  // Stage 2: Collect all classes & student counts, backfill /classes/{classId}
  const studentCountsByClass = new Map<string, number>();
  const allClassNames = new Set<string>();
  for (const cls of mergedSchoolClassesList) {
    const c = clampStr(cls, 30, '');
    if (c) allClassNames.add(c);
  }
  for (const st of mergedStudentsList) {
    const c = clampStr(st.kelas, 30, currentDb.school.kelas || 'X-1');
    if (c) {
      allClassNames.add(c);
      const k = c.toLowerCase();
      studentCountsByClass.set(k, (studentCountsByClass.get(k) ?? 0) + 1);
    }
  }

  for (const className of allClassNames) {
    const classId = makeClassDocId(className);
    const matchedWali = waliByClass.get(className.toLowerCase());
    const count = studentCountsByClass.get(className.toLowerCase()) ?? 0;
    const prevCls = existingClassDocs.get(classId);
    const needsWrite =
      !prevCls ||
      Number(prevCls.studentCount) !== count ||
      cleanEmail(prevCls.waliEmail) !== cleanEmail(matchedWali?.waliEmail) ||
      clampStr(prevCls.waliKelasId, 128, '') !== clampStr(matchedWali?.id, 128, '');
    if (needsWrite) {
      classOps.push((batch) =>
        batch.set(doc(db, 'classes', classId), buildSchoolClassPayload(className, count, matchedWali))
      );
      summary.classesSynced += 1;
    }
  }

  // Stage 3 & 4: Backfill /waliKelasAccounts + /waliKelasAccounts/{waliId}/classLinks/{classId}
  for (const wali of mergedWaliAccounts) {
    const waliTahun = clampStr(normalizeTahunPelajaran(wali.tahunPelajaran), 20, '');
    const waliId = toFirestoreDocId(
      wali.id || makeWaliAccountDocId(wali.className, waliTahun),
      'wali'
    );
    const cleanClass = clampStr(wali.className, 30, currentDb.school.kelas || 'X-1');
    const classId = makeClassDocId(cleanClass);
    const prevWali = existingWaliDocs.get(waliId);
    if (!prevWali || !prevWali.classId || !prevWali.schoolId) {
      waliOps.push((batch) =>
        batch.set(doc(db, 'waliKelasAccounts', waliId), {
          schoolId: 'school',
          classId,
          className: cleanClass,
          ...(waliTahun ? { tahunPelajaran: waliTahun } : {}),
          username: clampStr(wali.username, 40, waliId).toLowerCase(),
          waliEmail: cleanEmail(wali.waliEmail),
          fullName: clampStr(wali.fullName, 100, `Wali Kelas ${cleanClass}`),
          nip: clampStr(wali.nip, 40, ''),
          hasPassword: Boolean(wali.hasPassword),
          updatedAt: serverTimestamp(),
        })
      );
    }
    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      return summary;
    }
    let hasClassLink = false;
    try {
      const linkSnap = await getDoc(doc(db, 'waliKelasAccounts', waliId, 'classLinks', classId));
      hasClassLink = linkSnap.exists();
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'permission-denied' || code === 'unauthenticated') {
        return summary;
      }
      hasClassLink = false;
    }
    if (!hasClassLink) {
      waliLinkOps.push((batch) =>
        batch.set(
          doc(db, 'waliKelasAccounts', waliId, 'classLinks', classId),
          buildWaliClassLinkPayload({ ...wali, className: cleanClass }, waliId, classId)
        )
      );
      summary.waliLinksSynced += 1;
    }
  }

  // Stage 5 & 6: Backfill /students/{studentId} + subjectRecords + legacy subjectScores
  const studentById = new Map<string, Student>();
  for (const st of mergedStudentsList) {
    const sid = toFirestoreDocId(st.id, 'stu');
    studentById.set(sid, { ...st, id: sid });
    const prevStu = existingStudentDocs.get(sid);
    const stPayload = buildStudentPayload(
      { ...st, id: sid },
      resolvedSubjectsList,
      waliEmailsByClass,
      currentDb.school.kelas,
      undefined,
      waliByClass
    );
    const prevEnrolledSet = new Set(
      Array.isArray(prevStu?.enrolledSubjectIds)
        ? prevStu.enrolledSubjectIds.map((id) => toFirestoreDocId(String(id), 'sub'))
        : []
    );
    const hasMissingEnrolled = stPayload.enrolledSubjectIds.some((id) => !prevEnrolledSet.has(id));
    const hasMissingMeta = Boolean(
      prevStu &&
        ((stPayload.catatan && !clampStr(prevStu.catatan, 500, '')) ||
          (stPayload.kokurikuler && !clampStr(prevStu.kokurikuler, 1500, '')) ||
          (stPayload.tanggapanOrangTua && !clampStr(prevStu.tanggapanOrangTua, 500, '')) ||
          (stPayload.semester && !clampStr(prevStu.semester, 10, '')) ||
          (stPayload.tahunPelajaran && !clampStr(prevStu.tahunPelajaran, 20, '')) ||
          ((stPayload.ekstrakurikuler?.length ?? 0) > 0 &&
            (!Array.isArray(prevStu.ekstrakurikuler) || prevStu.ekstrakurikuler.length === 0)) ||
          ((stPayload.sakit > 0 || stPayload.izin > 0 || stPayload.tanpaKeterangan > 0) &&
            (Number(prevStu.sakit) || 0) === 0 &&
            (Number(prevStu.izin) || 0) === 0 &&
            (Number(prevStu.tanpaKeterangan) || 0) === 0))
    );
    const needsStuWrite =
      !prevStu ||
      !prevStu.classId ||
      (stPayload.waliKelasId && !prevStu.waliKelasId) ||
      (stPayload.lastInputByAccountId && !prevStu.lastInputByAccountId) ||
      hasMissingEnrolled ||
      hasMissingMeta ||
      personalUpdatedStudentIds.has(sid);
    if (needsStuWrite) {
      studentOps.push((batch) => batch.set(doc(db, 'students', sid), stPayload));
      summary.studentsSynced += 1;
    }

    for (const rawSubId of collectStudentSubjectKeys(st)) {
      const safeSubId = toFirestoreDocId(rawSubId, 'sub');
      const scoreKey = `${sid}__${safeSubId}`;
      const subj = getSubjectOrFallback(subjectById, rawSubId);
      const docData = buildSubjectScoreDocData(
        sid,
        rawSubId,
        subj,
        stPayload.allowedWaliEmails,
        st,
        uid,
        stPayload.classId
      );
      const hasData =
        docData.scores.length > 0 ||
        docData.finalScore !== undefined ||
        Boolean(docData.competencyNote);
      if (!hasData) continue;

      const prevNested = nestedScoreDataByKey.get(scoreKey);
      const prevLegacy = legacyScoreDataByKey.get(scoreKey);
      const scoreChangedFromPersonal =
        personalUpdatedStudentIds.has(sid) &&
        ((docData.finalScore !== undefined &&
          clampFinalScore(prevNested?.finalScore) !== docData.finalScore) ||
          (docData.competencyNote &&
            clampStr(prevNested?.competencyNote, 1000, '') !== docData.competencyNote) ||
          (docData.finalScore !== undefined &&
            clampFinalScore(prevLegacy?.finalScore) !== docData.finalScore) ||
          (docData.competencyNote &&
            clampStr(prevLegacy?.competencyNote, 1000, '') !== docData.competencyNote));
      const missingNested = !existingNestedScoreKeys.has(scoreKey);
      const missingLegacy = !existingLegacyScoreKeys.has(scoreKey);
      if (missingNested || scoreChangedFromPersonal) {
        scoreOps.push((batch) =>
          batch.set(doc(db, 'students', sid, 'subjectRecords', safeSubId), docData)
        );
        existingNestedScoreKeys.add(scoreKey);
        nestedScoreDataByKey.set(scoreKey, docData as unknown as Record<string, unknown>);
        summary.scoresSynced += 1;
      }
      if (missingLegacy || scoreChangedFromPersonal) {
        scoreOps.push((batch) =>
          batch.set(doc(db, 'subjectScores', makeScoreDocId(sid, safeSubId)), docData)
        );
        existingLegacyScoreKeys.add(scoreKey);
        legacyScoreDataByKey.set(scoreKey, docData as unknown as Record<string, unknown>);
      }
    }
  }

  for (const [key, data] of legacyScoreDataByKey.entries()) {
    if (existingNestedScoreKeys.has(key)) continue;
    const sid = clampStr(data.studentId, 128, '');
    const subId = clampStr(data.subjectId, 128, '');
    if (!sid || !subId || !studentById.has(sid)) continue;
    const st = studentById.get(sid)!;
    scoreOps.push((batch) =>
      batch.set(doc(db, 'students', sid, 'subjectRecords', subId), {
        studentId: sid,
        subjectId: subId,
        classId: makeClassDocId(st.kelas || currentDb.school.kelas || 'X-1'),
        teacherEmail: cleanEmail(data.teacherEmail),
        allowedWaliEmails: Array.isArray(data.allowedWaliEmails)
          ? data.allowedWaliEmails.map(String).slice(0, 10)
          : [],
        scores: clampScoreArray(data.scores),
        ...(clampFinalScore(data.finalScore) !== undefined
          ? { finalScore: clampFinalScore(data.finalScore) }
          : {}),
        ...(clampStr(data.competencyNote, 1000, '')
          ? { competencyNote: clampStr(data.competencyNote, 1000, '') }
          : {}),
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      })
    );
    summary.scoresSynced += 1;
  }

  for (const [key, data] of nestedScoreDataByKey.entries()) {
    if (existingLegacyScoreKeys.has(key)) continue;
    const sid = clampStr(data.studentId, 128, '');
    const subId = clampStr(data.subjectId, 128, '');
    if (!sid || !subId || !studentById.has(sid)) continue;
    const st = studentById.get(sid)!;
    scoreOps.push((batch) =>
      batch.set(doc(db, 'subjectScores', makeScoreDocId(sid, subId)), {
        studentId: sid,
        subjectId: subId,
        classId: makeClassDocId(st.kelas || currentDb.school.kelas || 'X-1'),
        teacherEmail: cleanEmail(data.teacherEmail),
        allowedWaliEmails: Array.isArray(data.allowedWaliEmails)
          ? data.allowedWaliEmails.map(String).slice(0, 10)
          : [],
        scores: clampScoreArray(data.scores),
        ...(clampFinalScore(data.finalScore) !== undefined
          ? { finalScore: clampFinalScore(data.finalScore) }
          : {}),
        ...(clampStr(data.competencyNote, 1000, '')
          ? { competencyNote: clampStr(data.competencyNote, 1000, '') }
          : {}),
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      })
    );
  }

  // Stage 7: Backfill missing or outdated /inputRaporAccounts/{accountId}/raporEntries/{studentId}
  for (const entry of allCandidateEntries) {
    const resolved = resolveInputAccount(entry.accountId, entry.accountUsername);
    const stuId = toFirestoreDocId(entry.studentId, 'stu');
    if (!resolved || !studentById.has(stuId)) continue;
    const { canonicalId: accId, account: acc } = resolved;
    const key = `${accId}__${stuId}`;
    const prevEntryDoc = existingEntryByKey.get(key);
    const incomingMs = entry.updatedAt ? Date.parse(entry.updatedAt) || 0 : 0;
    const prevEntryMs = prevEntryDoc ? getDocUpdatedAtMs(prevEntryDoc) : 0;
    const shouldUpdateExisting = Boolean(prevEntryDoc) && incomingMs > prevEntryMs;
    if (prevEntryDoc && !shouldUpdateExisting) continue;
    const st = studentById.get(stuId)!;
    const entryFields = buildInputRaporEntryFields(
      { id: accId, username: acc.username, fullName: acc.fullName || acc.username },
      stuId,
      st,
      currentDb.school,
      resolvedSubjectsList,
      'sync',
      uid
    );
    if (prevEntryDoc && shouldUpdateExisting) {
      const createdByUid = clampStr(prevEntryDoc.createdByUid, 128, uid);
      const createdAt = prevEntryDoc.createdAt ?? serverTimestamp();
      entryOps.push((batch) =>
        batch.set(doc(db, 'inputRaporAccounts', accId, 'raporEntries', stuId), {
          ...entryFields,
          createdByUid,
          createdAt,
        })
      );
    } else {
      entryOps.push((batch) =>
        batch.set(doc(db, 'inputRaporAccounts', accId, 'raporEntries', stuId), {
          ...entryFields,
          createdByUid: clampStr(uid, 128, 'system'),
          createdAt: serverTimestamp(),
        })
      );
    }
    existingEntryByKey.set(key, entryFields as Record<string, unknown>);
    summary.entriesSynced += 1;
  }

  // Stage 7b: Backfill entries for any student attributed by accountId OR username
  // so students saved with only lastInputByUsername (or a legacy accountId) appear immediately.
  const backfilledEntriesForUi: InputRaporEntry[] = [];
  for (const st of studentById.values()) {
    if (!st.lastInputByAccountId && !st.lastInputByUsername) continue;
    const resolved = resolveInputAccount(st.lastInputByAccountId, st.lastInputByUsername);
    if (!resolved) continue;
    const { canonicalId: accId, account: acc } = resolved;
    const key = `${accId}__${st.id}`;
    if (existingEntryByKey.has(key)) continue;
    const entryFields = buildInputRaporEntryFields(
      { id: accId, username: acc.username, fullName: acc.fullName || acc.username },
      st.id,
      st,
      currentDb.school,
      resolvedSubjectsList,
      'sync',
      uid
    );
    entryOps.push((batch) =>
      batch.set(doc(db, 'inputRaporAccounts', accId, 'raporEntries', st.id), {
        ...entryFields,
        createdByUid: clampStr(uid, 128, 'system'),
        createdAt: serverTimestamp(),
      })
    );
    existingEntryByKey.set(key, entryFields as Record<string, unknown>);
    const parsedForUi = parseInputRaporEntryDoc(st.id, {
      ...entryFields,
      updatedAt: new Date().toISOString(),
    });
    if (parsedForUi) {
      backfilledEntriesForUi.push(parsedForUi);
    }
    summary.entriesSynced += 1;
  }
  for (const e of backfilledEntriesForUi) registerEntry(e);
  const finalCandidateEntries: InputRaporEntry[] = Array.from(candidateByKey.values()).sort(
    (a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
  );

  // Stage 8–11: Many-to-Many Junction Sync
  const existingStuSubLinks = new Map<string, Record<string, unknown>>();
  for (const d of stuSubLinksSnap?.docs ?? []) existingStuSubLinks.set(d.id, d.data());

  const existingClsSubLinks = new Map<string, Record<string, unknown>>();
  for (const d of clsSubLinksSnap?.docs ?? []) existingClsSubLinks.set(d.id, d.data());

  const existingAccStuLinks = new Map<string, Record<string, unknown>>();
  for (const d of accStuLinksSnap?.docs ?? []) existingAccStuLinks.set(d.id, d.data());

  const existingWaliSubLinks = new Map<string, Record<string, unknown>>();
  for (const d of waliSubLinksSnap?.docs ?? []) existingWaliSubLinks.set(d.id, d.data());

  const classSubjectStats = new Map<
    string,
    { classId: string; className: string; subj: Subject; studentIds: Set<string> }
  >();

  for (const st of studentById.values()) {
    const className = clampStr(st.kelas, 30, currentDb.school.kelas || 'X-1');
    const classId = makeClassDocId(className);
    const allowedWaliEmails = waliEmailsByClass.get(className.toLowerCase()) ?? [];
    const enrolledSet = new Set(
      (st.enrolledSubjectIds ?? []).map((id) => toFirestoreDocId(id, 'sub'))
    );
    const scoredKeys = collectStudentSubjectKeys(st).map((id) => toFirestoreDocId(id, 'sub'));
    const allSubIds = new Set<string>([...enrolledSet, ...scoredKeys]);

    for (const safeSubId of allSubIds) {
      if (!isValidSafeDocId(safeSubId)) continue;
      const subj = getSubjectOrFallback(subjectById, safeSubId);
      const enrolled = enrolledSet.has(safeSubId);
      const hasScores =
        clampScoreArray(st.scores?.[safeSubId] ?? st.scores?.[subj.id]).length > 0 ||
        clampFinalScore(st.finalScores?.[safeSubId] ?? st.finalScores?.[subj.id]) !== undefined ||
        Boolean(clampStr(st.competencyNotes?.[safeSubId] ?? st.competencyNotes?.[subj.id], 1000, ''));
      if (!enrolled && !hasScores) continue;

      const linkId = makeJoinDocId(st.id, safeSubId);
      const prev = existingStuSubLinks.get(linkId);
      const needsWrite =
        !prev ||
        prev.classId !== classId ||
        Boolean(prev.enrolled) !== enrolled ||
        Boolean(prev.hasScores) !== hasScores ||
        cleanEmail(prev.teacherEmail) !== cleanEmail(subj.teacherEmail);
      if (needsWrite) {
        stuSubLinkOps.push((batch) =>
          batch.set(
            doc(db, 'studentSubjectLinks', linkId),
            buildStudentSubjectLinkPayload(st, subj, classId, allowedWaliEmails, enrolled, hasScores)
          )
        );
        summary.studentSubjectLinksSynced += 1;
      }

      const clsSubId = makeJoinDocId(classId, safeSubId);
      const stat = classSubjectStats.get(clsSubId) ?? {
        classId,
        className,
        subj,
        studentIds: new Set<string>(),
      };
      stat.studentIds.add(st.id);
      classSubjectStats.set(clsSubId, stat);
    }
  }

  for (const [clsSubId, stat] of classSubjectStats.entries()) {
    const matchedWali = waliByClass.get(stat.className.toLowerCase());
    const waliEmail = cleanEmail(matchedWali?.waliEmail);
    const count = stat.studentIds.size;
    const prev = existingClsSubLinks.get(clsSubId);
    const needsWrite =
      !prev ||
      Number(prev.enrolledStudentCount) !== count ||
      cleanEmail(prev.teacherEmail) !== cleanEmail(stat.subj.teacherEmail) ||
      cleanEmail(prev.waliEmail) !== waliEmail;
    if (needsWrite) {
      clsSubLinkOps.push((batch) =>
        batch.set(
          doc(db, 'classSubjectLinks', clsSubId),
          buildClassSubjectLinkPayload(stat.classId, stat.className, stat.subj, waliEmail, count)
        )
      );
      summary.classSubjectLinksSynced += 1;
    }

    if (matchedWali?.id) {
      const waliId = toFirestoreDocId(matchedWali.id, 'wali');
      const waliSubId = makeJoinDocId(waliId, stat.subj.id);
      const prevWs = existingWaliSubLinks.get(waliSubId);
      const needsWsWrite =
        !prevWs ||
        prevWs.classId !== stat.classId ||
        cleanEmail(prevWs.waliEmail) !== waliEmail ||
        cleanEmail(prevWs.teacherEmail) !== cleanEmail(stat.subj.teacherEmail);
      if (needsWsWrite) {
        waliSubLinkOps.push((batch) =>
          batch.set(
            doc(db, 'waliSubjectLinks', waliSubId),
            buildWaliSubjectLinkPayload({ ...matchedWali, id: waliId, className: stat.className }, stat.classId, stat.subj)
          )
        );
        summary.waliSubjectLinksSynced += 1;
      }
    }
  }

  for (const [key, data] of existingEntryByKey.entries()) {
    const resolved = resolveInputAccount(
      clampStr(data.accountId, 128, ''),
      clampStr(data.accountUsername, 40, '')
    );
    const stuId = toFirestoreDocId(clampStr(data.studentId, 128, ''), 'stu');
    if (!resolved || !studentById.has(stuId)) continue;
    const { canonicalId: accId, account: acc } = resolved;
    const st = studentById.get(stuId)!;
    const classId = makeClassDocId(st.kelas || currentDb.school.kelas || 'X-1');
    const filledCount = Math.max(0, Math.min(40, Number(data.filledSubjectsCount) || 0));
    const avgScore = clampFinalScore(data.averageFinalScore);
    const srcRaw = clampStr(data.source, 20, 'sync');
    const source: 'manual' | 'import' | 'sync' =
      srcRaw === 'manual' || srcRaw === 'import' ? srcRaw : 'sync';
    const linkId = makeJoinDocId(accId, stuId);
    const prev = existingAccStuLinks.get(linkId);
    const needsWrite =
      !prev ||
      prev.classId !== classId ||
      Number(prev.filledSubjectsCount) !== filledCount ||
      clampFinalScore(prev.averageFinalScore) !== avgScore;
    if (needsWrite) {
      accStuLinkOps.push((batch) =>
        batch.set(
          doc(db, 'accountStudentLinks', linkId),
          buildAccountStudentLinkPayload(
            { id: accId, username: acc.username, fullName: acc.fullName || acc.username },
            st,
            classId,
            filledCount,
            source,
            avgScore
          )
        )
      );
      summary.accountStudentLinksSynced += 1;
    }
    void key;
  }

  // Execute stages strictly sequentially (parents before children/junctions),
  // with bounded parallel chunks of size 8 inside each stage.
  // Re-verify Firebase Auth before every stage in case the user signed out mid-sync.
  const stages: Array<{
    ops: BatchOp[];
    path: string;
    options: { chunkSize: number; concurrency: number };
  }> = [
    { ops: schoolOps, path: 'settings/school', options: { chunkSize: 1, concurrency: 1 } },
    { ops: subjectOps, path: 'subjects', options: { chunkSize: 10, concurrency: 3 } },
    { ops: accountOps, path: 'inputRaporAccounts', options: { chunkSize: 10, concurrency: 3 } },
    { ops: classOps, path: 'classes', options: { chunkSize: 10, concurrency: 3 } },
    { ops: waliOps, path: 'waliKelasAccounts', options: { chunkSize: 10, concurrency: 3 } },
    { ops: studentOps, path: 'students', options: { chunkSize: 10, concurrency: 3 } },
    { ops: waliLinkOps, path: 'waliKelasAccounts/classLinks', options: { chunkSize: 8, concurrency: 3 } },
    { ops: scoreOps, path: 'students/subjectRecords', options: { chunkSize: 8, concurrency: 4 } },
    { ops: entryOps, path: 'inputRaporAccounts/raporEntries', options: { chunkSize: 8, concurrency: 3 } },
    { ops: stuSubLinkOps, path: 'studentSubjectLinks', options: { chunkSize: 8, concurrency: 4 } },
    { ops: clsSubLinkOps, path: 'classSubjectLinks', options: { chunkSize: 10, concurrency: 4 } },
    { ops: waliSubLinkOps, path: 'waliSubjectLinks', options: { chunkSize: 8, concurrency: 3 } },
    { ops: accStuLinkOps, path: 'accountStudentLinks', options: { chunkSize: 8, concurrency: 3 } },
  ];
  for (const stage of stages) {
    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      return summary;
    }
    await commitInChunks(stage.ops, stage.path, stage.options);
  }

  const mergedClassesList = collectUniqueClassNames([
    ...mergedSchoolClassesList,
    ...Array.from(allClassNames),
  ]);
  const mergedDb: SasDatabase = {
    school: {
      ...currentDb.school,
      classes: mergedClassesList,
    },
    printOptions: currentDb.printOptions,
    subjects: resolvedSubjectsList.sort((a, b) => a.order - b.order),
    students: mergedStudentsList.sort((a, b) => a.name.localeCompare(b.name)),
    waliKelasAccounts: mergedWaliAccounts.sort((a, b) => a.className.localeCompare(b.className)),
    inputRaporAccounts: mergedInputAccounts.sort((a, b) => a.fullName.localeCompare(b.fullName)),
    inputRaporEntries: finalCandidateEntries,
  };
  summary.mergedDb = mergedDb;

  return summary;
}



