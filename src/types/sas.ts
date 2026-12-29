export type AppLogoPreset =
  | 'spreadsheet'
  | 'graduation'
  | 'book'
  | 'award'
  | 'school'
  | 'shield';

export type AppLogoColor =
  | 'blue'
  | 'emerald'
  | 'indigo'
  | 'rose'
  | 'slate'
  | 'amber';

export interface SchoolConfig {
  appName?: string;
  appLogoUrl?: string;
  appLogoPreset?: AppLogoPreset;
  appLogoColor?: AppLogoColor;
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

export interface SchoolClass {
  id: string;
  schoolId: string;
  name: string;
  waliKelasId?: string;
  waliKelasUsername?: string;
  waliEmail: string;
  studentCount: number;
  updatedAt?: string;
}

export interface WaliClassLink {
  waliKelasId: string;
  classId: string;
  className: string;
  waliEmail: string;
  fullName: string;
  updatedAt?: string;
}

export interface StudentSubjectLink {
  id: string;
  studentId: string;
  subjectId: string;
  classId: string;
  kelas: string;
  studentName: string;
  subjectName: string;
  teacherEmail: string;
  allowedWaliEmails: string[];
  enrolled: boolean;
  hasScores: boolean;
  updatedAt?: string;
}

export interface ClassSubjectLink {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  subjectGroup: string;
  teacherEmail: string;
  waliEmail: string;
  enrolledStudentCount: number;
  updatedAt?: string;
}

export interface AccountStudentLink {
  id: string;
  accountId: string;
  accountUsername: string;
  accountName: string;
  studentId: string;
  studentName: string;
  classId: string;
  kelas: string;
  filledSubjectsCount: number;
  averageFinalScore?: number;
  source: 'manual' | 'import' | 'sync';
  updatedAt?: string;
}

export interface WaliSubjectLink {
  id: string;
  waliKelasId: string;
  waliEmail: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  teacherEmail: string;
  updatedAt?: string;
}

export interface Subject {
  id: string;
  schoolId?: string;
  name: string;
  group: string;
  order: number;
  teacherUsername: string;
  teacherEmail?: string;
  teacherName: string;
  teacherNip: string;
  hasPassword?: boolean;
}

export interface Attendance {
  sakit: number;
  izin: number;
  tanpaKeterangan: number;
}

export interface EkstrakurikulerItem {
  name: string;
  description: string;
}

export interface Student {
  id: string;
  classId?: string;
  waliKelasId?: string;
  name: string;
  nis: string;
  nisn: string;
  kelas: string;
  namaSekolah?: string;
  alamatSekolah?: string;
  fase?: string;
  semester?: string;
  tahunPelajaran?: string;
  scores: Record<string, number[]>;
  finalScores?: Record<string, number>;
  competencyNotes?: Record<string, string>;
  enrolledSubjectIds: string[];
  attendance: Attendance;
  catatan: string;
  kokurikuler?: string;
  ekstrakurikuler?: EkstrakurikulerItem[];
  tanggapanOrangTua?: string;
  lastInputByAccountId?: string;
  lastInputByUsername?: string;
}

export type ReportFormat = 'sumatif' | 'rapor_akhir';

export interface PrintOptions {
  showOverallAverageRow: boolean;
  showQrSignatures: boolean;
  showParentSignLine: boolean;
  paperSize: 'A4' | 'F4';
  reportFormat?: ReportFormat;
  fontSize?: number;
}

export interface InputRaporSubjectScoreEntry {
  subjectId: string;
  subjectName: string;
  finalScore?: number;
  competencyNote?: string;
}

export interface InputRaporEntry {
  id: string;
  accountId: string;
  accountUsername: string;
  accountName: string;
  studentId: string;
  studentName: string;
  nis: string;
  nisn?: string;
  kelas: string;
  classId?: string;
  semester?: string;
  tahunPelajaran?: string;
  filledSubjectsCount: number;
  averageFinalScore?: number;
  enrolledSubjectIds?: string[];
  subjectEntries?: InputRaporSubjectScoreEntry[];
  kokurikuler?: string;
  ekstrakurikuler?: EkstrakurikulerItem[];
  tanggapanOrangTua?: string;
  sakit: number;
  izin: number;
  tanpaKeterangan: number;
  catatan: string;
  source: 'manual' | 'import' | 'sync';
  updatedAt?: string;
}

export interface SasDatabase {
  school: SchoolConfig;
  classes?: SchoolClass[];
  subjects: Subject[];
  students: Student[];
  printOptions: PrintOptions;
  waliKelasAccounts?: WaliKelasAccount[];
  inputRaporAccounts?: InputRaporAccount[];
  inputRaporEntries?: InputRaporEntry[];
}

export type ActiveTab =
  | 'beranda'
  | 'kelas'
  | 'rekap'
  | 'import'
  | 'siswa'
  | 'input_rapor'
  | 'rapor'
  | 'erapor_k13'
  | 'identitas_siswa'
  | 'gabung'
  | 'guru'
  | 'walikelas'
  | 'akun_input_rapor'
  | 'cetak'
  | 'profil'
  | 'pengaturan';

export type UserRole = 'admin' | 'teacher' | 'walikelas' | 'input_rapor';

export type PersonalAccountStatus = 'admin' | 'walikelas' | 'guru_mapel' | 'siswa';

export const PERSONAL_ACCOUNT_STATUS_OPTIONS: ReadonlyArray<{
  value: PersonalAccountStatus;
  label: string;
}> = [
  { value: 'admin', label: 'Admin' },
  { value: 'walikelas', label: 'Wali Kelas' },
  { value: 'guru_mapel', label: 'Guru Mapel' },
  { value: 'siswa', label: 'Siswa' },
];

export function normalizePersonalAccountStatus(
  raw: unknown
): PersonalAccountStatus | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (cleaned === 'admin' || cleaned === 'administrator') return 'admin';
  if (cleaned === 'walikelas' || cleaned === 'wali_kelas') return 'walikelas';
  if (cleaned === 'guru_mapel' || cleaned === 'gurumapel' || cleaned === 'guru') return 'guru_mapel';
  if (cleaned === 'siswa' || cleaned === 'murid' || cleaned === 'peserta_didik') return 'siswa';
  return undefined;
}

export function getPersonalAccountStatusLabel(status?: PersonalAccountStatus | string): string {
  const normalized = normalizePersonalAccountStatus(status);
  if (normalized === 'admin') return 'Admin';
  if (normalized === 'walikelas') return 'Wali Kelas';
  if (normalized === 'guru_mapel') return 'Guru Mapel';
  if (normalized === 'siswa') return 'Siswa';
  return '';
}

export interface AuthUser {
  role: UserRole;
  username: string;
  displayName: string;
  subjectIds: string[];
  managedClasses?: string[];
  nip?: string;
  email?: string;
  accountId?: string;
  accountStatus?: PersonalAccountStatus;
  waliClassName?: string;
  authProvider?: 'firebase' | 'server';
}

export interface WaliKelasAccount {
  id: string;
  schoolId?: string;
  classId?: string;
  className: string;
  tahunPelajaran?: string;
  username: string;
  waliEmail?: string;
  fullName: string;
  nip: string;
  hasPassword: boolean;
}

export interface InputRaporAccount {
  id: string;
  schoolId?: string;
  username: string;
  email?: string;
  fullName: string;
  note?: string;
  accountStatus?: PersonalAccountStatus;
  waliClassName?: string;
  active: boolean;
  hasPassword: boolean;
}

export interface ProvisionedCredential {
  subjectId: string;
  subjectName: string;
  teacherName: string;
  username: string;
  password: string;
}

export interface ProvisionedWaliCredential {
  className: string;
  fullName: string;
  username: string;
  password: string;
}

export interface GoogleSheetLinkConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  lastSyncedAt: string | null;
  linkedByEmail?: string;
}

export interface AdminEmailAccess {
  email: string;
  label: string;
  addedByEmail: string;
}

