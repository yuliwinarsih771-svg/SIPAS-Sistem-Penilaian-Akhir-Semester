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
  PrintOptions,
  SasDatabase,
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

const BOOTSTRAPPED_ADMIN_EMAIL = 'yuliwinarsih771@guru.sma.belajar.id';

export function toFirestoreDocId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

export function makeWaliAccountDocId(className: string): string {
  const slug = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return toFirestoreDocId(`wali_${slug || 'kelas'}`, 'wali');
}

export function makeScoreDocId(studentId: string, subjectId: string): string {
  const sid = toFirestoreDocId(studentId, 'stu').slice(0, 60);
  const sub = toFirestoreDocId(subjectId, 'sub').slice(0, 60);
  return `${sid}__${sub}`;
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
  uid: string
) {
  const cleanScores = clampScoreArray(st.scores?.[subjectId]);
  const finalVal = clampFinalScore(st.finalScores?.[subjectId]);
  const compNote = clampStr(st.competencyNotes?.[subjectId], 1000, '');
  return {
    studentId,
    subjectId: toFirestoreDocId(subjectId, 'sub'),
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

function buildSchoolPayload(school: SchoolConfig, printOptions: PrintOptions) {
  const classes = Array.from(
    new Set(
      [school.kelas, ...(school.classes ?? [])]
        .map((c) => clampStr(c, 30, ''))
        .filter(Boolean)
    )
  )
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 60);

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

  return {
    accountId: safeAccountId,
    accountUsername,
    accountName,
    studentId: safeStudentId,
    studentName: clampStr(String(st.name || '').toUpperCase(), 120, 'SISWA'),
    nis: clampStr(st.nis, 30, '-'),
    nisn: clampStr(st.nisn, 30, ''),
    kelas: clampStr(st.kelas, 30, school.kelas || 'X-1'),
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
  operatorAccount?: OperatorAccountMeta
) {
  const kelas = clampStr(st.kelas, 30, defaultKelas || 'X-1');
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

async function commitInChunks(ops: BatchOp[], pathContext: string): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      op(batch);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, pathContext);
    }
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

        if (isValidSafeDocId(accountId)) {
          try {
            const accountSnap = await getDoc(doc(db, 'inputRaporAccounts', accountId));
            if (accountSnap.exists()) {
              const accData = accountSnap.data() as Record<string, unknown>;
              active = accData.active !== false;
              resolvedUsername = clampStr(accData.username, 40, resolvedUsername);
              resolvedFullName = clampStr(accData.fullName, 100, resolvedFullName);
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

        return {
          role: 'input_rapor',
          username: resolvedUsername,
          email,
          ...(isValidSafeDocId(accountId) ? { accountId } : {}),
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
  const allowedViewerEmails = collectAllViewerEmails(waliAccounts);

  const normalizedSubjects: Subject[] = sourceDb.subjects.map((s, idx) => ({
    ...s,
    id: toFirestoreDocId(s.id, `sub_${idx + 1}`),
    teacherEmail: cleanEmail(s.teacherEmail),
  }));
  const subjectById = buildResolvedSubjectMap(normalizedSubjects);

  const ops: BatchOp[] = [];

  ops.push((batch) => {
    batch.set(
      doc(db, 'settings', 'school'),
      buildSchoolPayload(sourceDb.school, sourceDb.printOptions)
    );
  });

  for (const subj of normalizedSubjects) {
    ops.push((batch) => {
      batch.set(doc(db, 'subjects', subj.id), {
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

  for (const wali of waliAccounts) {
    const waliId = toFirestoreDocId(wali.id || `wali_${wali.className}`, 'wali');
    ops.push((batch) => {
      batch.set(doc(db, 'waliKelasAccounts', waliId), {
        className: clampStr(wali.className, 30, sourceDb.school.kelas),
        username: clampStr(wali.username, 40, waliId).toLowerCase(),
        waliEmail: cleanEmail(wali.waliEmail),
        fullName: clampStr(wali.fullName, 100, `Wali Kelas ${wali.className}`),
        nip: clampStr(wali.nip, 40, ''),
        hasPassword: Boolean(wali.hasPassword),
        updatedAt: serverTimestamp(),
      });
    });
  }

  for (const acc of sourceDb.inputRaporAccounts ?? []) {
    const accId = toFirestoreDocId(acc.id || `irap_${acc.username}`, 'irap');
    const uname = clampStr(acc.username, 40, accId).toLowerCase();
    if (!isValidCredentialUsername(uname)) continue;
    const nextEmail = cleanEmail(acc.email);
    const fullName = clampStr(acc.fullName, 100, uname);
    const note = clampStr(acc.note, 160, '');
    const active = acc.active !== false;
    ops.push((batch) =>
      batch.set(doc(db, 'inputRaporAccounts', accId), {
        username: uname,
        email: nextEmail,
        fullName,
        ...(note ? { note } : {}),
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

  for (const st of sourceDb.students) {
    const studentId = toFirestoreDocId(st.id, 'stu');
    const studentPayload = buildStudentPayload(
      { ...st, id: studentId },
      normalizedSubjects,
      waliMap,
      sourceDb.school.kelas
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
        uid
      );
      if (docData.scores.length === 0 && docData.finalScore === undefined && !docData.competencyNote) {
        continue;
      }
      const scoreId = makeScoreDocId(studentId, subjectId);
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

function parseSubjectDoc(id: string, data: Record<string, unknown>): Subject {
  return {
    id,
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
  return {
    id,
    className: clampStr(data.className, 30, ''),
    username: clampStr(data.username, 40, id),
    waliEmail: cleanEmail(data.waliEmail),
    fullName: clampStr(data.fullName, 100, ''),
    nip: clampStr(data.nip, 40, ''),
    hasPassword: Boolean(data.hasPassword),
  };
}

function parseInputRaporAccountDoc(id: string, data: Record<string, unknown>): InputRaporAccount {
  return {
    id,
    username: clampStr(data.username, 40, id).toLowerCase(),
    email: cleanEmail(data.email),
    fullName: clampStr(data.fullName, 100, ''),
    note: clampStr(data.note, 160, ''),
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
  entries: InputRaporEntry[]
): Student[] {
  if (entries.length === 0) return students;
  const entryByStudentId = new Map<string, InputRaporEntry>();
  for (const entry of entries) {
    if (!entryByStudentId.has(entry.studentId)) {
      entryByStudentId.set(entry.studentId, entry);
    }
  }
  return students.map((st) => {
    const entry = entryByStudentId.get(st.id);
    if (!entry || !entry.subjectEntries || entry.subjectEntries.length === 0) {
      return st;
    }
    let nextFinalScores: Record<string, number> | undefined = st.finalScores
      ? { ...st.finalScores }
      : undefined;
    let nextNotes: Record<string, string> | undefined = st.competencyNotes
      ? { ...st.competencyNotes }
      : undefined;
    let changed = false;

    for (const subEntry of entry.subjectEntries) {
      if (
        subEntry.finalScore !== undefined &&
        (nextFinalScores?.[subEntry.subjectId] === undefined ||
          !Number.isFinite(nextFinalScores[subEntry.subjectId]))
      ) {
        if (!nextFinalScores) nextFinalScores = {};
        nextFinalScores[subEntry.subjectId] = subEntry.finalScore;
        changed = true;
      }
      if (subEntry.competencyNote && !nextNotes?.[subEntry.subjectId]) {
        if (!nextNotes) nextNotes = {};
        nextNotes[subEntry.subjectId] = subEntry.competencyNote;
        changed = true;
      }
    }

    if (!changed) return st;
    return {
      ...st,
      ...(nextFinalScores ? { finalScores: nextFinalScores } : {}),
      ...(nextNotes ? { competencyNotes: nextNotes } : {}),
      ...(st.enrolledSubjectIds.length === 0 && entry.enrolledSubjectIds?.length
        ? { enrolledSubjectIds: entry.enrolledSubjectIds }
        : {}),
    };
  });
}

interface StudentSubjectDataMaps {
  scores: Map<string, Record<string, number[]>>;
  finalScores: Map<string, Record<string, number>>;
  competencyNotes: Map<string, Record<string, string>>;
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
  const lastInputByAccountId = clampStr(data.lastInputByAccountId, 128, '');
  const lastInputByUsername = clampStr(data.lastInputByUsername, 40, '');
  return {
    id,
    name: clampStr(data.name, 120, 'SISWA'),
    nis: clampStr(data.nis, 30, '-'),
    nisn: clampStr(data.nisn, 30, ''),
    kelas: clampStr(data.kelas, 30, ''),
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
  docs: Array<{ data: () => Record<string, unknown> }>
): StudentSubjectDataMaps {
  const scores = new Map<string, Record<string, number[]>>();
  const finalScores = new Map<string, Record<string, number>>();
  const competencyNotes = new Map<string, Record<string, string>>();
  for (const d of docs) {
    const data = d.data();
    const studentId = clampStr(data.studentId, 128, '');
    const subjectId = clampStr(data.subjectId, 128, '');
    if (!studentId || !subjectId) continue;
    if (!scores.has(studentId)) scores.set(studentId, {});
    scores.get(studentId)![subjectId] = clampScoreArray(data.scores);

    const finalVal = clampFinalScore(data.finalScore);
    if (finalVal !== undefined) {
      if (!finalScores.has(studentId)) finalScores.set(studentId, {});
      finalScores.get(studentId)![subjectId] = finalVal;
    }

    const compNote = clampStr(data.competencyNote, 1000, '');
    if (compNote) {
      if (!competencyNotes.has(studentId)) competencyNotes.set(studentId, {});
      competencyNotes.get(studentId)![subjectId] = compNote;
    }
  }
  return { scores, finalScores, competencyNotes };
}

export function subscribeAdminDatabase(
  fallback: SasDatabase,
  onData: (db: SasDatabase) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  let schoolData: Record<string, unknown> | undefined;
  let subjectDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let waliDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let inputRaporDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let inputRaporEntryDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let studentDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let scoreDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];

  const ready = {
    school: false,
    subjects: false,
    wali: false,
    inputRapor: false,
    inputRaporEntries: false,
    students: false,
    scores: false,
  };

  function emitIfReady() {
    if (
      !ready.school ||
      !ready.subjects ||
      !ready.wali ||
      !ready.inputRapor ||
      !ready.inputRaporEntries ||
      !ready.students ||
      !ready.scores
    ) {
      return;
    }
    const { school, printOptions } = parseSchoolDoc(schoolData, fallback);
    const subjects = subjectDocs
      .map((d) => parseSubjectDoc(d.id, d.data()))
      .sort((a, b) => a.order - b.order);
    const waliKelasAccounts = waliDocs
      .map((d) => parseWaliDoc(d.id, d.data()))
      .sort((a, b) => a.className.localeCompare(b.className));
    const inputRaporAccounts = inputRaporDocs
      .map((d) => parseInputRaporAccountDoc(d.id, d.data()))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    const inputRaporEntries = inputRaporEntryDocs
      .map((d) => parseInputRaporEntryDoc(d.id, d.data()))
      .filter((e): e is InputRaporEntry => Boolean(e))
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    const subjectMaps = buildScoresByStudentMap(scoreDocs);
    const rawStudents = studentDocs
      .map((d) => parseStudentDoc(d.id, d.data(), subjectMaps))
      .sort((a, b) => a.name.localeCompare(b.name));
    const students = hydrateStudentsFromInputRaporEntries(rawStudents, inputRaporEntries);

    onData({
      school,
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
      () => {
        // Non-fatal fallback if collectionGroup listener hits transient permission/index state
        ready.inputRaporEntries = true;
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
  ];

  return () => {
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
  let subjectDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let studentDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let scoreDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
  let entryDocs: Array<{ id: string; data: () => Record<string, unknown> }> = [];

  const hasAccountScope = Boolean(accountId && isValidSafeDocId(accountId));
  const ready = {
    school: false,
    subjects: false,
    students: false,
    scores: false,
    entries: !hasAccountScope,
  };

  function emitIfReady() {
    if (!ready.school || !ready.subjects || !ready.students || !ready.scores || !ready.entries) {
      return;
    }
    const { school, printOptions } = parseSchoolDoc(schoolData, fallback);
    const subjects = subjectDocs
      .map((d) => parseSubjectDoc(d.id, d.data()))
      .sort((a, b) => a.order - b.order);
    const subjectMaps = buildScoresByStudentMap(scoreDocs);
    const inputRaporEntries = entryDocs
      .map((d) => parseInputRaporEntryDoc(d.id, d.data()))
      .filter((e): e is InputRaporEntry => Boolean(e))
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    const rawStudents = studentDocs
      .map((d) => parseStudentDoc(d.id, d.data(), subjectMaps))
      .sort((a, b) => a.name.localeCompare(b.name));
    const students = hydrateStudentsFromInputRaporEntries(rawStudents, inputRaporEntries);
    onData({ school, printOptions, subjects, students, inputRaporEntries });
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

  const ready = { school: false, subjects: false, students: false, scores: false };

  function emitIfReady() {
    if (!ready.school || !ready.subjects || !ready.students || !ready.scores) return;
    const { school, printOptions } = parseSchoolDoc(schoolData, fallback);
    const subjects = subjectDocs
      .map((d) => parseSubjectDoc(d.id, d.data()))
      .sort((a, b) => a.order - b.order);
    const subjectMaps = buildScoresByStudentMap(scoreDocs);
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

  const ready = {
    school: false,
    subjects: false,
    wali: false,
    students: false,
    scores: false,
  };

  function emitIfReady() {
    if (!ready.school || !ready.subjects || !ready.wali || !ready.students || !ready.scores) {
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
    const subjectMaps = buildScoresByStudentMap(scoreDocs);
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
  ];

  return () => {
    for (const u of unsubs) u();
  };
}

// --- Firestore Write Operations ---

export async function saveSchoolConfigFirestore(
  school: SchoolConfig,
  printOptions: PrintOptions
): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'school'), buildSchoolPayload(school, printOptions));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/school');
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
  const student: Student = {
    ...studentData,
    id,
    ...(opMeta
      ? {
          lastInputByAccountId: toFirestoreDocId(opMeta.id, 'irap'),
          lastInputByUsername: clampStr(opMeta.username, 40, '').toLowerCase(),
        }
      : {}),
  };
  const waliMap = collectWaliEmailsByClass(currentDb.waliKelasAccounts ?? []);
  const payload = buildStudentPayload(
    student,
    currentDb.subjects,
    waliMap,
    currentDb.school.kelas,
    opMeta
  );

  const ops: BatchOp[] = [
    (batch) => batch.set(doc(db, 'students', id), payload),
  ];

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
  }

  const subjectById = buildResolvedSubjectMap(currentDb.subjects);
  for (const subId of collectStudentSubjectKeys(student)) {
    const subj = getSubjectOrFallback(subjectById, subId);
    const scoreId = makeScoreDocId(id, subId);
    const docData = buildSubjectScoreDocData(
      id,
      subId,
      subj,
      payload.allowedWaliEmails,
      student,
      uid
    );
    const hasData =
      docData.scores.length > 0 ||
      docData.finalScore !== undefined ||
      Boolean(docData.competencyNote);
    if (hasData) {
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
  const studentWithMeta: Student = {
    ...student,
    id: studentId,
    ...(opMeta
      ? {
          lastInputByAccountId: toFirestoreDocId(opMeta.id, 'irap'),
          lastInputByUsername: clampStr(opMeta.username, 40, '').toLowerCase(),
        }
      : {}),
  };
  const waliMap = collectWaliEmailsByClass(currentDb.waliKelasAccounts ?? []);
  const payload = buildStudentPayload(
    studentWithMeta,
    currentDb.subjects,
    waliMap,
    currentDb.school.kelas,
    opMeta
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

  if (opMeta) {
    const safeAccountId = toFirestoreDocId(opMeta.id, 'irap');
    const entryRef = doc(db, 'inputRaporAccounts', safeAccountId, 'raporEntries', studentId);
    const entryFields = buildInputRaporEntryFields(
      opMeta,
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
    } else {
      ops.push((batch) =>
        batch.set(entryRef, {
          ...entryFields,
          createdByUid: clampStr(uid, 128, 'system'),
          createdAt: serverTimestamp(),
        })
      );
    }
  }

  for (const subId of allSubKeys) {
    const subj = getSubjectOrFallback(subjectById, subId);
    const scoreId = makeScoreDocId(studentId, subId);
    const docData = buildSubjectScoreDocData(
      studentId,
      subId,
      subj,
      payload.allowedWaliEmails,
      student,
      uid
    );
    const hasData =
      docData.scores.length > 0 ||
      docData.finalScore !== undefined ||
      Boolean(docData.competencyNote);

    if (hasData) {
      ops.push((batch) => batch.set(doc(db, 'subjectScores', scoreId), docData));
    } else if (prevStudent) {
      if (options?.isLimitedOperator) {
        ops.push((batch) =>
          batch.set(doc(db, 'subjectScores', scoreId), {
            studentId,
            subjectId: toFirestoreDocId(subId, 'sub'),
            teacherEmail: cleanEmail(subj.teacherEmail),
            allowedWaliEmails: payload.allowedWaliEmails,
            scores: [],
            updatedByUid: uid,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        ops.push((batch) => batch.delete(doc(db, 'subjectScores', scoreId)));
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
  const waliMap = collectWaliEmailsByClass(currentDb.waliKelasAccounts ?? []);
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
      const docPayload = buildStudentPayload(merged, currentDb.subjects, waliMap, nextSchool.kelas);
      ops.push((batch) =>
        batch.set(doc(db, 'students', toFirestoreDocId(merged.id, 'stu')), docPayload)
      );
      updatedCount += 1;
      return;
    }

    const newStudent: Student = {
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
    nextStudents.push(newStudent);
    const docPayload = buildStudentPayload(newStudent, currentDb.subjects, waliMap, nextSchool.kelas);
    ops.push((batch) => batch.set(doc(db, 'students', newStudent.id), docPayload));
    importedCount += 1;
  });

  nextSchool.classes = Array.from(classSet).filter(Boolean).sort((a, b) => a.localeCompare(b));
  ops.push((batch) =>
    batch.set(doc(db, 'settings', 'school'), buildSchoolPayload(nextSchool, currentDb.printOptions))
  );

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
  const canonicalWaliId = makeWaliAccountDocId(cleanClassName);
  const nextEmail = cleanEmail(payload.waliEmail);
  const existingAccounts = [...(currentDb.waliKelasAccounts ?? [])];
  const matchingExisting = existingAccounts.filter(
    (w) => w.className.trim().toLowerCase() === cleanClassName.toLowerCase()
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
    username: nextUsername,
    waliEmail: nextEmail,
    fullName: clampStr(payload.fullName, 100, `Wali Kelas ${cleanClassName}`),
    nip: clampStr(payload.nip, 40, ''),
    hasPassword: nextHasPassword,
  };

  const mergedAccounts = existingAccounts.filter(
    (w) => w.className.trim().toLowerCase() !== cleanClassName.toLowerCase()
  );
  mergedAccounts.push(nextRecord);

  const waliMap = collectWaliEmailsByClass(mergedAccounts);
  const allowedViewerEmails = collectAllViewerEmails(mergedAccounts);

  const ops: BatchOp[] = [];

  // Clean up any duplicate legacy docs for the same class if present
  for (const dup of matchingExisting.slice(1)) {
    const dupId = toFirestoreDocId(dup.id, 'wali');
    if (dupId !== targetDocId) {
      ops.push((batch) => batch.delete(doc(db, 'waliKelasAccounts', dupId)));
    }
  }

  ops.push((batch) =>
    batch.set(doc(db, 'waliKelasAccounts', targetDocId), {
      className: nextRecord.className,
      username: nextRecord.username,
      waliEmail: nextEmail,
      fullName: nextRecord.fullName,
      nip: nextRecord.nip,
      hasPassword: nextHasPassword,
      updatedAt: serverTimestamp(),
    })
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
    cleanClassName.toLowerCase() === (currentDb.school.kelas || '').trim().toLowerCase();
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

  // Update allowedWaliEmails on matching class students & scores
  const subjectById = new Map(currentDb.subjects.map((s) => [s.id, s]));
  for (const st of currentDb.students) {
    if ((st.kelas || currentDb.school.kelas || '').trim().toLowerCase() !== cleanClassName.toLowerCase()) {
      continue;
    }
    const safeStudentId = toFirestoreDocId(st.id, 'stu');
    const stPayload = buildStudentPayload(st, currentDb.subjects, waliMap, currentDb.school.kelas);
    ops.push((batch) => batch.set(doc(db, 'students', safeStudentId), stPayload));

    for (const subId of collectStudentSubjectKeys(st)) {
      const subj = subjectById.get(subId);
      if (!subj) continue;
      const docData = buildSubjectScoreDocData(
        safeStudentId,
        subId,
        subj,
        stPayload.allowedWaliEmails,
        st,
        uid
      );
      if (docData.scores.length === 0 && docData.finalScore === undefined && !docData.competencyNote) {
        continue;
      }
      const scoreId = makeScoreDocId(safeStudentId, subId);
      ops.push((batch) => batch.set(doc(db, 'subjectScores', scoreId), docData));
    }
  }

  await commitInChunks(ops, `waliKelasAccounts/${targetDocId}`);
}

export async function saveAllWaliAccountsFirestore(
  items: Array<{
    className: string;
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
  const subjectUsernames = new Set(
    currentDb.subjects.map((s) => s.teacherUsername.trim().toLowerCase()).filter(Boolean)
  );
  const existingAccounts = [...(currentDb.waliKelasAccounts ?? [])];
  const existingByClass = new Map<string, WaliKelasAccount[]>();
  for (const acc of existingAccounts) {
    const key = acc.className.trim().toLowerCase();
    const list = existingByClass.get(key) ?? [];
    list.push(acc);
    existingByClass.set(key, list);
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
    const key = acc.className.trim().toLowerCase();
    if (!mergedMap.has(key)) {
      mergedMap.set(key, acc);
    }
  }

  const newHashesByUsername = new Map<string, string>();
  const oldUsernamesRemoved = new Set<string>();

  for (const item of items) {
    const cleanClass = clampStr(item.className, 30, item.className);
    const key = cleanClass.toLowerCase();
    const existingList = existingByClass.get(key) ?? [];
    const primaryExisting = existingList[0];
    const targetDocId = toFirestoreDocId(
      primaryExisting?.id || makeWaliAccountDocId(cleanClass),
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
      username: nextUsername,
      waliEmail: cleanEmail(item.waliEmail),
      fullName: clampStr(item.fullName, 100, `Wali Kelas ${cleanClass}`),
      nip: clampStr(item.nip, 40, ''),
      hasPassword: Boolean(resolvedHash) || Boolean(primaryExisting?.hasPassword),
    };
    mergedMap.set(key, nextRecord);

    ops.push((batch) =>
      batch.set(doc(db, 'waliKelasAccounts', targetDocId), {
        className: nextRecord.className,
        username: nextRecord.username,
        waliEmail: nextRecord.waliEmail ?? '',
        fullName: nextRecord.fullName,
        nip: nextRecord.nip,
        hasPassword: Boolean(nextRecord.hasPassword),
        updatedAt: serverTimestamp(),
      })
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

  // Sync school classes and default class wali info
  const defaultClassKey = (currentDb.school.kelas || '').trim().toLowerCase();
  const defaultWali = mergedMap.get(defaultClassKey);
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

  // Sync allowedWaliEmails on students & subjectScores
  const subjectById = new Map(currentDb.subjects.map((s) => [s.id, s]));
  for (const st of currentDb.students) {
    const safeStudentId = toFirestoreDocId(st.id, 'stu');
    const stPayload = buildStudentPayload(st, currentDb.subjects, waliMap, currentDb.school.kelas);
    ops.push((batch) => batch.set(doc(db, 'students', safeStudentId), stPayload));

    for (const subId of collectStudentSubjectKeys(st)) {
      const subj = subjectById.get(subId);
      if (!subj) continue;
      const docData = buildSubjectScoreDocData(
        safeStudentId,
        subId,
        subj,
        stPayload.allowedWaliEmails,
        st,
        uid
      );
      if (docData.scores.length === 0 && docData.finalScore === undefined && !docData.competencyNote) {
        continue;
      }
      const scoreId = makeScoreDocId(safeStudentId, subId);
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
  const existingByClass = new Map(
    (currentDb.waliKelasAccounts ?? []).map((w) => [w.className.trim().toLowerCase(), w])
  );
  const mergedAccounts: WaliKelasAccount[] = accounts.map((acc) => {
    const existing = existingByClass.get(acc.className.trim().toLowerCase());
    const docId = toFirestoreDocId(
      existing?.id || makeWaliAccountDocId(acc.className),
      'wali'
    );
    const uname = clampStr(acc.username, 40, docId).toLowerCase();
    const hasNewHash = Boolean(credentialHashesByUsername[uname]);
    return {
      id: docId,
      className: clampStr(acc.className, 30, acc.className),
      username: uname,
      waliEmail: cleanEmail(existing?.waliEmail || acc.waliEmail),
      fullName: clampStr(existing?.fullName || acc.fullName, 100, `Wali Kelas ${acc.className}`),
      nip: clampStr(existing?.nip ?? acc.nip, 40, ''),
      hasPassword: hasNewHash || Boolean(acc.hasPassword) || Boolean(existing?.hasPassword),
    };
  });

  const ops: BatchOp[] = mergedAccounts.map((acc) => (batch) => {
    batch.set(doc(db, 'waliKelasAccounts', acc.id), {
      className: acc.className,
      username: acc.username,
      waliEmail: acc.waliEmail ?? '',
      fullName: acc.fullName,
      nip: acc.nip,
      hasPassword: Boolean(acc.hasPassword),
      updatedAt: serverTimestamp(),
    });
  });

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
  const subjectById = buildResolvedSubjectMap(currentDb.subjects);
  for (const st of currentDb.students) {
    const safeStudentId = toFirestoreDocId(st.id, 'stu');
    const stPayload = buildStudentPayload(st, currentDb.subjects, waliMap, currentDb.school.kelas);
    ops.push((batch) => batch.set(doc(db, 'students', safeStudentId), stPayload));
    for (const subId of collectStudentSubjectKeys(st)) {
      const subj = getSubjectOrFallback(subjectById, subId);
      const docData = buildSubjectScoreDocData(
        safeStudentId,
        subId,
        subj,
        stPayload.allowedWaliEmails,
        st,
        uid
      );
      if (docData.scores.length === 0 && docData.finalScore === undefined && !docData.competencyNote) {
        continue;
      }
      const scoreId = makeScoreDocId(safeStudentId, subId);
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
  const studentClass = (student?.kelas || currentDb.school.kelas || '').trim().toLowerCase();
  const fallbackWaliEmails = waliMap.get(studentClass) ?? [];
  const teacherEmail = cleanEmail(subject?.teacherEmail) || cleanEmail(auth.currentUser?.email);

  const scoreRef = doc(db, 'subjectScores', scoreId);
  const hasExistingDoc =
    createdScoreDocIds.has(scoreId) ||
    Boolean(student && Object.prototype.hasOwnProperty.call(student.scores ?? {}, subjectId));

  try {
    if (hasExistingDoc) {
      try {
        await updateDoc(scoreRef, {
          scores: cleanScores,
          updatedByUid: uid,
          updatedAt: serverTimestamp(),
        });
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

    await setDoc(scoreRef, {
      studentId: safeStudentId,
      subjectId: safeSubjectId,
      teacherEmail,
      allowedWaliEmails: resolvedWaliEmails,
      scores: cleanScores,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
    createdScoreDocIds.add(scoreId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subjectScores/${scoreId}`);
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
  const active = payload.active !== false;
  const hasPassword = Boolean(resolvedHash) || Boolean(existing?.hasPassword);

  const ops: BatchOp[] = [
    (batch) =>
      batch.set(doc(db, 'inputRaporAccounts', docId), {
        username: nextUsername,
        email: nextEmail,
        fullName,
        ...(note ? { note } : {}),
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
        active,
        updatedAt: serverTimestamp(),
      })
    );
  }

  if (oldEmail && EMAIL_ID_REGEX.test(oldEmail) && (oldEmail !== nextEmail || !active)) {
    ops.push((batch) => batch.delete(doc(db, 'inputRaporAccess', oldEmail)));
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
  }

  await commitInChunks(ops, `inputRaporAccounts/${docId}`);
  return {
    id: docId,
    username: nextUsername,
    email: nextEmail,
    fullName,
    note,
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
  }
  await commitInChunks(ops, `inputRaporAccounts/${docId}`);
}



