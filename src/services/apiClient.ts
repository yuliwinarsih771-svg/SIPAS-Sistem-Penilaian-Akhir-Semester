import {
  AppLogoColor,
  AppLogoPreset,
  AuthUser,
  GoogleSheetLinkConfig,
  InputRaporAccount,
  InputRaporEntry,
  PersonalAccountStatus,
  PrintOptions,
  ProvisionedCredential,
  ProvisionedWaliCredential,
  SasDatabase,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';

// Session Bearer token held strictly in JS memory (never localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (${res.status})`);
  }
  return data;
}

export interface AuthStatusResponse {
  adminClaimed: boolean;
  envPasscodeActive: boolean;
  googleLoginAvailable: boolean;
  appName?: string;
  appLogoUrl?: string;
  appLogoPreset?: AppLogoPreset;
  appLogoColor?: AppLogoColor;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiFetch<AuthStatusResponse>('/api/auth/status');
}

export async function bootstrapAdminAccount(payload: {
  username: string;
  password: string;
  displayName: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/bootstrap-admin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(res.token);
  return res;
}

export async function loginWithPassword(
  username: string,
  password: string
): Promise<{ token: string; user: AuthUser }> {
  const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setAuthToken(res.token);
  return res;
}

export async function loginWithGoogleToken(
  idToken: string
): Promise<{ token: string; user: AuthUser }> {
  const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ idToken }),
  });
  setAuthToken(res.token);
  return res;
}

export async function fetchAdminBootstrap(): Promise<SasDatabase> {
  return apiFetch<SasDatabase>('/api/admin/bootstrap');
}

export async function fetchTeacherWorkspace(): Promise<{
  school: SchoolConfig;
  subjects: Subject[];
  students: Student[];
}> {
  return apiFetch('/api/teacher/workspace');
}

export async function saveSchoolConfigApi(
  school: SchoolConfig,
  printOptions: PrintOptions
): Promise<{ school: SchoolConfig; printOptions: PrintOptions }> {
  return apiFetch('/api/admin/school', {
    method: 'PUT',
    body: JSON.stringify({ school, printOptions }),
  });
}

export async function uploadBrandLogoApi(pngDataUrl: string): Promise<{ logoUrl: string }> {
  return apiFetch('/api/admin/logo', {
    method: 'POST',
    body: JSON.stringify({ pngDataUrl }),
  });
}

export async function deleteBrandLogoApi(): Promise<void> {
  await apiFetch('/api/admin/logo', {
    method: 'DELETE',
  });
}

export async function addStudentApi(student: Omit<Student, 'id'>): Promise<{ student: Student }> {
  return apiFetch('/api/admin/students', {
    method: 'POST',
    body: JSON.stringify(student),
  });
}

export async function updateStudentApi(student: Student): Promise<{ student: Student }> {
  return apiFetch(`/api/admin/students/${encodeURIComponent(student.id)}`, {
    method: 'PUT',
    body: JSON.stringify(student),
  });
}

export async function deleteStudentApi(studentId: string): Promise<void> {
  await apiFetch(`/api/admin/students/${encodeURIComponent(studentId)}`, {
    method: 'DELETE',
  });
}

export interface ImportStudentPayloadItem {
  name: string;
  nis: string;
  nisn: string;
  kelas: string;
  namaSekolah?: string;
  alamatSekolah?: string;
  fase?: string;
  semester?: string;
  tahunPelajaran?: string;
}

export async function importStudentsApi(payload: {
  students: ImportStudentPayloadItem[];
  duplicateMode: 'skip' | 'update' | 'add';
  applySchoolFromFirst: boolean;
}): Promise<{
  students: Student[];
  school: SchoolConfig;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
}> {
  return apiFetch('/api/admin/students/import', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function saveSubjectsListApi(subjects: Subject[]): Promise<{ subjects: Subject[] }> {
  return apiFetch('/api/admin/subjects', {
    method: 'PUT',
    body: JSON.stringify({ subjects }),
  });
}

export async function saveTeacherAccountApi(
  subjectId: string,
  payload: {
    teacherUsername: string;
    teacherEmail?: string;
    teacherName: string;
    teacherNip: string;
    newPassword?: string;
  }
): Promise<{ subjects: Subject[] }> {
  return apiFetch(`/api/admin/teacher-accounts/${encodeURIComponent(subjectId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function bulkProvisionTeacherAccountsApi(payload: {
  mode: 'random' | 'uniform';
  password?: string;
  overwriteExisting: boolean;
  subjects?: Array<{
    id: string;
    name?: string;
    group?: string;
    order?: number;
    teacherUsername?: string;
    teacherName?: string;
    teacherNip?: string;
    teacherEmail?: string;
  }>;
}): Promise<{ subjects: Subject[]; credentials: ProvisionedCredential[] }> {
  return apiFetch('/api/admin/teacher-accounts/bulk-provision', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface PendingTeacherScoreSync {
  studentId: string;
  subjectId: string;
  scores: number[];
  updatedAt: string;
}

export async function fetchPendingTeacherScoresApi(): Promise<{
  pending: PendingTeacherScoreSync[];
}> {
  return apiFetch('/api/admin/pending-teacher-scores');
}

export async function ackPendingTeacherScoresApi(
  items: Array<{ studentId: string; subjectId: string; updatedAt: string }>
): Promise<void> {
  await apiFetch('/api/admin/pending-teacher-scores/ack', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

export interface PendingWaliNoteSync {
  studentId: string;
  attendance: {
    sakit: number;
    izin: number;
    tanpaKeterangan: number;
  };
  catatan: string;
  updatedAt: string;
}

export async function fetchPendingWaliNotesApi(): Promise<{
  pending: PendingWaliNoteSync[];
}> {
  return apiFetch('/api/admin/pending-wali-notes');
}

export async function ackPendingWaliNotesApi(
  items: Array<{ studentId: string; updatedAt: string }>
): Promise<void> {
  await apiFetch('/api/admin/pending-wali-notes/ack', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

export async function saveTeacherSubjectScoreApi(
  studentId: string,
  subjectId: string,
  scores: number[]
): Promise<{ studentId: string; subjectId: string; scores: number[] }> {
  return apiFetch(
    `/api/teacher/scores/${encodeURIComponent(studentId)}/${encodeURIComponent(subjectId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ scores }),
    }
  );
}

export async function batchSaveTeacherSubjectScoresApi(
  subjectId: string,
  updates: Array<{ studentId: string; scores: number[] }>
): Promise<void> {
  await apiFetch(`/api/teacher/scores/${encodeURIComponent(subjectId)}/batch`, {
    method: 'POST',
    body: JSON.stringify({ updates }),
  });
}

export async function saveWaliKelasAccountApi(
  className: string,
  payload: {
    tahunPelajaran?: string;
    username: string;
    waliEmail?: string;
    fullName: string;
    nip: string;
    newPassword?: string;
  }
): Promise<{ waliKelasAccounts: WaliKelasAccount[]; school?: SchoolConfig }> {
  return apiFetch(`/api/admin/walikelas-accounts/${encodeURIComponent(className)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function bulkProvisionWaliKelasAccountsApi(payload: {
  mode: 'random' | 'uniform';
  password?: string;
  overwriteExisting: boolean;
  tahunPelajaran?: string;
  accounts?: Array<{
    className: string;
    tahunPelajaran?: string;
    username?: string;
    fullName?: string;
    nip?: string;
    waliEmail?: string;
  }>;
}): Promise<{ waliKelasAccounts: WaliKelasAccount[]; credentials: ProvisionedWaliCredential[] }> {
  return apiFetch('/api/admin/walikelas-accounts/bulk-provision', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchWaliKelasWorkspace(): Promise<{
  school: SchoolConfig;
  printOptions: PrintOptions;
  subjects: Subject[];
  students: Student[];
  managedClasses: string[];
  waliProfiles: WaliKelasAccount[];
}> {
  return apiFetch('/api/walikelas/workspace');
}

export async function updateWaliKelasStudentNotesApi(
  studentId: string,
  payload: {
    attendance: { sakit: number; izin: number; tanpaKeterangan: number };
    catatan: string;
  }
): Promise<{ student: Student }> {
  return apiFetch(`/api/walikelas/students/${encodeURIComponent(studentId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function restoreDatabaseApi(db: SasDatabase): Promise<SasDatabase> {
  return apiFetch<SasDatabase>('/api/admin/restore', {
    method: 'POST',
    body: JSON.stringify(db),
  });
}

export async function resetDatabaseApi(): Promise<SasDatabase> {
  return apiFetch<SasDatabase>('/api/admin/reset', {
    method: 'POST',
  });
}

export async function fetchGoogleSheetConfigApi(): Promise<{
  googleSheetConfig: GoogleSheetLinkConfig | null;
}> {
  return apiFetch('/api/admin/google-sheet');
}

export async function saveGoogleSheetConfigApi(
  config: GoogleSheetLinkConfig
): Promise<{ googleSheetConfig: GoogleSheetLinkConfig }> {
  return apiFetch('/api/admin/google-sheet', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
}

export async function clearGoogleSheetConfigApi(): Promise<void> {
  await apiFetch('/api/admin/google-sheet', {
    method: 'DELETE',
  });
}

export interface AppsScriptConfigPayload {
  webAppUrl: string;
  secretKey: string;
  autoSyncEnabled: boolean;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  lastSyncedAt: string | null;
  lastSyncSummary?: string | null;
  lastSyncError?: string | null;
}

export async function fetchAppsScriptConfigApi(): Promise<{
  appsScriptConfig: AppsScriptConfigPayload | null;
}> {
  return apiFetch('/api/admin/apps-script-config');
}

export async function saveAppsScriptConfigApi(
  config: AppsScriptConfigPayload
): Promise<{ appsScriptConfig: AppsScriptConfigPayload }> {
  return apiFetch('/api/admin/apps-script-config', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
}

export async function clearAppsScriptConfigApi(): Promise<void> {
  await apiFetch('/api/admin/apps-script-config', {
    method: 'DELETE',
  });
}

// --- Personal Input Rapor Jadi Account APIs ---

export interface SaveInputRaporAccountPayload {
  id?: string;
  username: string;
  email?: string;
  fullName: string;
  note?: string;
  accountStatus?: PersonalAccountStatus;
  waliClassName?: string;
  active: boolean;
  newPassword?: string;
  cloudMirror?: boolean;
}

export async function createInputRaporAccountApi(
  payload: SaveInputRaporAccountPayload
): Promise<{ account: InputRaporAccount; inputRaporAccounts: InputRaporAccount[] }> {
  return apiFetch('/api/admin/input-rapor-accounts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateInputRaporAccountApi(
  accountId: string,
  payload: SaveInputRaporAccountPayload
): Promise<{ account: InputRaporAccount; inputRaporAccounts: InputRaporAccount[] }> {
  return apiFetch(`/api/admin/input-rapor-accounts/${encodeURIComponent(accountId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteInputRaporAccountApi(
  accountId: string
): Promise<{ ok: boolean; inputRaporAccounts: InputRaporAccount[] }> {
  return apiFetch(`/api/admin/input-rapor-accounts/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
  });
}

export async function fetchInputRaporWorkspace(): Promise<{
  school: SchoolConfig;
  printOptions?: PrintOptions;
  subjects: Subject[];
  students: Student[];
  waliKelasAccounts?: WaliKelasAccount[];
  inputRaporEntries?: InputRaporEntry[];
}> {
  return apiFetch('/api/input-rapor/workspace');
}

export async function createInputRaporStudentApi(
  student: Omit<Student, 'id'>
): Promise<{ student: Student; sheetSynced?: boolean; sheetError?: string }> {
  return apiFetch('/api/input-rapor/students', {
    method: 'POST',
    body: JSON.stringify(student),
  });
}

export async function updateInputRaporStudentApi(
  student: Student
): Promise<{ student: Student; sheetSynced?: boolean; sheetError?: string }> {
  return apiFetch(`/api/input-rapor/students/${encodeURIComponent(student.id)}`, {
    method: 'PUT',
    body: JSON.stringify(student),
  });
}

export async function syncInputRaporPacketApi(payload: {
  students: Student[];
  inputRaporEntries: InputRaporEntry[];
  schoolClasses?: string[];
}): Promise<{
  syncedStudents: number;
  syncedEntries: number;
  sheetSynced?: boolean;
  sheetError?: string;
  school: SchoolConfig;
  printOptions?: PrintOptions;
  subjects: Subject[];
  students: Student[];
  waliKelasAccounts?: WaliKelasAccount[];
  inputRaporEntries?: InputRaporEntry[];
}> {
  return apiFetch('/api/input-rapor/sync', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface PendingInputRaporStudentSync {
  student: Student;
  accountId?: string;
  username?: string;
  displayName?: string;
  updatedAt: string;
}

export async function fetchPendingInputRaporStudentsApi(): Promise<{
  pending: PendingInputRaporStudentSync[];
}> {
  return apiFetch('/api/admin/pending-input-rapor-students');
}

export async function ackPendingInputRaporStudentsApi(
  items: Array<{ studentId: string; updatedAt: string }>
): Promise<void> {
  await apiFetch('/api/admin/pending-input-rapor-students/ack', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}
