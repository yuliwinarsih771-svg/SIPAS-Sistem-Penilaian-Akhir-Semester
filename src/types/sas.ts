export interface SchoolConfig {
  appName?: string;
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

export interface Subject {
  id: string;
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

export interface Student {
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
  scores: Record<string, number[]>;
  enrolledSubjectIds: string[];
  attendance: Attendance;
  catatan: string;
}

export interface PrintOptions {
  showOverallAverageRow: boolean;
  showQrSignatures: boolean;
  showParentSignLine: boolean;
  paperSize: 'A4' | 'F4';
}

export interface SasDatabase {
  school: SchoolConfig;
  subjects: Subject[];
  students: Student[];
  printOptions: PrintOptions;
  waliKelasAccounts?: WaliKelasAccount[];
}

export type ActiveTab =
  | 'kelas'
  | 'rekap'
  | 'import'
  | 'siswa'
  | 'gabung'
  | 'guru'
  | 'walikelas'
  | 'cetak'
  | 'pengaturan';

export type UserRole = 'admin' | 'teacher' | 'walikelas';

export interface AuthUser {
  role: UserRole;
  username: string;
  displayName: string;
  subjectIds: string[];
  managedClasses?: string[];
  nip?: string;
  email?: string;
  authProvider?: 'firebase' | 'server';
}

export interface WaliKelasAccount {
  id: string;
  className: string;
  username: string;
  waliEmail?: string;
  fullName: string;
  nip: string;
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

