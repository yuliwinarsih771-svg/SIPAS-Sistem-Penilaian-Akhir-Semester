/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Contact,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileUp,
  GraduationCap,
  Home,
  IdCard,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Pencil,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_APP_NAME,
  DEFAULT_DATABASE,
  getAppName,
  resolveRaporAkhirSubjects,
  sanitizeAppLogoColor,
  sanitizeAppLogoPreset,
  sanitizeAppLogoUrl,
} from './constants/defaultData';
import { cacheAppBrand } from './utils/appBrand';
import {
  formatAcademicPeriodLabel,
  getAvailableAcademicPeriods,
  getAvailableSemesters,
  getAvailableTahunPelajaran,
  loadActiveSemesterPref,
  loadActiveTahunPelajaranPref,
  makeAcademicPeriodKey,
  matchesAcademicPeriod,
  normalizeSemesterKey,
  normalizeTahunPelajaran,
  parseAcademicPeriodValue,
  saveActiveAcademicPeriodPref,
  saveActiveSemesterPref,
  saveActiveTahunPelajaranPref,
} from './utils/semesterFilter';
import { AppBrandLogo } from './components/AppBrandLogo';

const AdminBerandaView = lazy(() =>
  import('./components/AdminBerandaView').then((m) => ({ default: m.AdminBerandaView }))
);
const AppProfileView = lazy(() =>
  import('./components/AppProfileView').then((m) => ({ default: m.AppProfileView }))
);
const ClassLedgerView = lazy(() =>
  import('./components/ClassLedgerView').then((m) => ({ default: m.ClassLedgerView }))
);
const ClassMenuView = lazy(() =>
  import('./components/ClassMenuView').then((m) => ({ default: m.ClassMenuView }))
);
const FinalReportEditorView = lazy(() =>
  import('./components/FinalReportEditorView').then((m) => ({ default: m.FinalReportEditorView }))
);
const FinalReportInputView = lazy(() =>
  import('./components/FinalReportInputView').then((m) => ({ default: m.FinalReportInputView }))
);
const ImportStudentsView = lazy(() =>
  import('./components/ImportStudentsView').then((m) => ({ default: m.ImportStudentsView }))
);
const InputRaporAccountsView = lazy(() =>
  import('./components/InputRaporAccountsView').then((m) => ({ default: m.InputRaporAccountsView }))
);
const InputRaporPortalView = lazy(() =>
  import('./components/InputRaporPortalView').then((m) => ({ default: m.InputRaporPortalView }))
);
const FormatK13View = lazy(() =>
  import('./components/FormatK13View').then((m) => ({ default: m.FormatK13View }))
);
const IdentitasSiswaView = lazy(() =>
  import('./components/IdentitasSiswaView').then((m) => ({ default: m.IdentitasSiswaView }))
);
const LoginScreen = lazy(() =>
  import('./components/LoginScreen').then((m) => ({ default: m.LoginScreen }))
);
const PrintPreviewView = lazy(() =>
  import('./components/PrintPreviewView').then((m) => ({ default: m.PrintPreviewView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const StudentEditorView = lazy(() =>
  import('./components/StudentEditorView').then((m) => ({ default: m.StudentEditorView }))
);
const SubjectMergeView = lazy(() =>
  import('./components/SubjectMergeView').then((m) => ({ default: m.SubjectMergeView }))
);
const TeacherAccountsView = lazy(() =>
  import('./components/TeacherAccountsView').then((m) => ({ default: m.TeacherAccountsView }))
);
const TeacherPortalView = lazy(() =>
  import('./components/TeacherPortalView').then((m) => ({ default: m.TeacherPortalView }))
);
const WaliKelasAccountsView = lazy(() =>
  import('./components/WaliKelasAccountsView').then((m) => ({ default: m.WaliKelasAccountsView }))
);
const WaliKelasPortalView = lazy(() =>
  import('./components/WaliKelasPortalView').then((m) => ({ default: m.WaliKelasPortalView }))
);
const loadFirebaseAuth = () => import('./firebaseAuth');
import {
  ackPendingInputRaporStudentsApi,
  ackPendingTeacherScoresApi,
  ackPendingWaliNotesApi,
  addStudentApi,
  batchSaveTeacherSubjectScoresApi,
  bulkProvisionTeacherAccountsApi,
  bulkProvisionWaliKelasAccountsApi,
  clearAppsScriptConfigApi,
  clearGoogleSheetConfigApi,
  createInputRaporAccountApi,
  createInputRaporStudentApi,
  deleteBrandLogoApi,
  deleteInputRaporAccountApi,
  deleteStudentApi,
  fetchAdminBootstrap,
  fetchAppsScriptConfigApi,
  fetchGoogleSheetConfigApi,
  fetchInputRaporWorkspace,
  fetchPendingInputRaporStudentsApi,
  fetchPendingTeacherScoresApi,
  fetchPendingWaliNotesApi,
  fetchTeacherWorkspace,
  fetchWaliKelasWorkspace,
  getAuthToken,
  ImportStudentPayloadItem,
  importStudentsApi,
  loginWithGoogleToken,
  resetDatabaseApi,
  restoreDatabaseApi,
  saveAppsScriptConfigApi,
  saveGoogleSheetConfigApi,
  saveSchoolConfigApi,
  saveSubjectsListApi,
  saveTeacherAccountApi,
  saveTeacherSubjectScoreApi,
  saveWaliKelasAccountApi,
  setAuthToken,
  syncInputRaporPacketApi,
  updateInputRaporAccountApi,
  updateInputRaporStudentApi,
  updateStudentApi,
  updateWaliKelasStudentNotesApi,
  uploadBrandLogoApi,
} from './services/apiClient';

const loadFirestoreDb = () => import('./services/firestoreDb');
const loadGoogleSheetCloudLink = () => import('./services/googleSheetCloudLink');
const loadGoogleSheetsDb = () => import('./services/googleSheetsDb');
const loadPasswordHash = () => import('./utils/passwordHash');
import {
  ActiveTab,
  AdminEmailAccess,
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
} from './types/sas';
import {
  PersonalSyncPacket,
  buildAccountRecordFromPacket,
  buildPersonalSyncPacket,
  loadAllPersonalLocalBackups,
} from './utils/personalSyncPacket';
import {
  AppsScriptConfig,
  computeDatabaseSignature,
  loadAppsScriptConfig,
  loadDatabaseFromAppsScript,
  saveAppsScriptConfig,
  syncDatabaseToAppsScript,
} from './utils/appsScriptDatabase';

const PRIMARY_ADMIN_EMAIL = 'yuliwinarsih771@guru.sma.belajar.id';

const ADMIN_NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: typeof Users }> = [
  { id: 'beranda', label: 'Beranda', icon: Home },
  { id: 'kelas', label: 'Menu Kelas', icon: GraduationCap },
  { id: 'rekap', label: 'Daftar & Rekap Siswa', icon: Users },
  { id: 'import', label: 'Import Siswa', icon: FileUp },
  { id: 'siswa', label: 'Input Nilai per Siswa', icon: UserCheck },
  { id: 'input_rapor', label: 'Input Data Rapor Jadi', icon: FilePlus2 },
  { id: 'rapor', label: 'Edit Rapor Jadi', icon: ClipboardCheck },
  { id: 'erapor_k13', label: 'Format eRapor K13', icon: BookOpenCheck },
  { id: 'identitas_siswa', label: 'Identitas Peserta Didik', icon: Contact },
  { id: 'gabung', label: 'Gabung Nilai Mapel', icon: Layers },
  { id: 'guru', label: 'Akun Guru Mapel', icon: UserCog },
  { id: 'walikelas', label: 'Wali Kelas & Catatan', icon: ShieldCheck },
  { id: 'akun_input_rapor', label: 'Akun Input Rapor', icon: KeyRound },
  { id: 'cetak', label: 'Pratinjau & Cetak', icon: Printer },
  { id: 'profil', label: 'Profil Aplikasi', icon: IdCard },
  { id: 'pengaturan', label: 'Sekolah & Mapel', icon: Settings },
];

const TAB_DESCRIPTIONS: Record<ActiveTab, string> = {
  beranda: 'Ringkasan portal, kartu identitas aktif, akses cepat seluruh menu, dan daftar siswa.',
  kelas: 'Kelola daftar kelas, pantau statistik per kelas, dan buka rekap atau cetak per kelas.',
  rekap: 'Rekapitulasi nilai seluruh siswa, peringkat kelas, dan rata-rata akhir otomatis.',
  import: 'Impor data identitas siswa massal menggunakan templat Nama, NIS, NISN, Sekolah, Alamat, Kelas, Fase, Semester & Tahun.',
  siswa: 'Kelola identitas, nilai sumatif tiap mata pelajaran, ketidakhadiran, dan Catatan Wali Kelas.',
  input_rapor: 'Input langsung data rapor jadi per siswa (Halaman 1–3) atau impor massal Excel sesuai format Laporan Hasil Belajar.',
  rapor: 'Edit langsung Nilai Akhir rapor, Capaian Kompetensi, Kokurikuler, Ekstrakurikuler, Ketidakhadiran, dan Tanggapan Orang Tua.',
  erapor_k13: 'Input, edit, pratinjau, cetak, dan ekspor PDF format eRapor SMA K13 (C. Keterampilan, D. Ekstrakurikuler, E. Prestasi, F. Ketidakhadiran, G. Catatan Wali Kelas, H. Tanggapan Orang Tua/Wali).',
  identitas_siswa: 'Input, edit, unggah pas foto 3×4, pratinjau, cetak, dan ekspor PDF lembar Identitas Peserta Didik (No. 1–18 lengkap).',
  gabung: 'Gabungkan nilai per mata pelajaran untuk seluruh kelas atau tempel langsung dari Excel.',
  guru: 'Atur username, password, dan Email Google guru mata pelajaran agar dapat login mandiri untuk input nilai.',
  walikelas: 'Atur akun, Email Google Wali Kelas, serta kelola Catatan Wali Kelas untuk setiap kelas.',
  akun_input_rapor: 'Buat dan kelola akun personal yang hanya memiliki akses ke menu Input Data Rapor Jadi.',
  cetak: 'Pratinjau dokumen Laporan Hasil Penilaian Sumatif Siswa siap cetak.',
  profil: 'Ubah nama aplikasi, unggah atau atur logo aplikasi, dan pilih ikon serta warna identitas portal.',
  pengaturan: 'Atur nama aplikasi, profil sekolah, wali kelas, kepala sekolah, daftar mapel, database Google Sheets, dan cadangan data.',
};

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [database, setDatabase] = useState<SasDatabase>(DEFAULT_DATABASE);
  const [activeSemester, setActiveSemester] = useState<string>(
    () => loadActiveSemesterPref() || normalizeSemesterKey(DEFAULT_DATABASE.school.semester) || '2'
  );
  const [activeTahunPelajaran, setActiveTahunPelajaran] = useState<string>(
    () =>
      loadActiveTahunPelajaranPref() ||
      normalizeTahunPelajaran(DEFAULT_DATABASE.school.tahunPelajaran) ||
      '2024/2025'
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('beranda');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [berandaSearchNonce, setBerandaSearchNonce] = useState(0);
  const [waliManagedClasses, setWaliManagedClasses] = useState<string[]>([]);
  const [waliProfiles, setWaliProfiles] = useState<WaliKelasAccount[]>([]);
  const [googleSheetConfig, setGoogleSheetConfig] = useState<GoogleSheetLinkConfig | null>(null);
  const [appsScriptConfig, setAppsScriptConfig] = useState<AppsScriptConfig | null>(() =>
    loadAppsScriptConfig()
  );
  const [operatorSheetFeedback, setOperatorSheetFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    nonce: number;
  } | null>(null);
  const [adminEmailInvites, setAdminEmailInvites] = useState<AdminEmailAccess[]>([]);
  const [previewTeacherSubjectId, setPreviewTeacherSubjectId] = useState<string | null>(null);
  const [pendingScoresFlushed, setPendingScoresFlushed] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameSaving, setRenameSaving] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [syncingAllDb, setSyncingAllDb] = useState(false);
  const [syncDbBanner, setSyncDbBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const hasCheckedSheetMigrationRef = useRef(false);
  const hasCheckedAppsScriptMigrationRef = useRef(false);
  const hasSyncedPublicBrandingRef = useRef(false);
  const hasFlushedPendingScoresRef = useRef(false);
  const hasRunOneToManyBackfillRef = useRef(false);
  const flushInFlightRef = useRef(false);
  const flushPromiseRef = useRef<Promise<void> | null>(null);
  const flushPendingNowRef = useRef<(() => Promise<void>) | null>(null);
  const lastServerSyncSigRef = useRef('');
  const lastPulledServerPersonalSigRef = useRef('');
  const lastAppsScriptSigRef = useRef('');
  const appsScriptSyncInFlightRef = useRef(false);

  const appName = getAppName(database.school.appName);

  useEffect(() => {
    if (!authUser || !dataReady) return;
    cacheAppBrand({
      appName,
      appLogoUrl: database.school.appLogoUrl,
      appLogoPreset: database.school.appLogoPreset,
      appLogoColor: database.school.appLogoColor,
    });
    document.title = `${appName} — Penilaian Sumatif & Cetak Laporan Siswa`;
  }, [
    authUser,
    dataReady,
    appName,
    database.school.appLogoUrl,
    database.school.appLogoPreset,
    database.school.appLogoColor,
  ]);

  const isCloudMode = authUser?.authProvider === 'firebase';
  const isPrimaryAdmin =
    isCloudMode && authUser?.email?.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
  const canManageAdmins = isCloudMode && authUser?.role === 'admin';

  // Restore existing Firebase Google session on page refresh / cross-device reload
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | undefined;

    Promise.all([import('firebase/auth'), loadFirebaseAuth()])
      .then(([{ onAuthStateChanged }, { auth }]) => {
        if (!active) return;
        unsub = onAuthStateChanged(auth, async (fbUser) => {
          if (fbUser && fbUser.email && fbUser.emailVerified) {
            try {
              const { resolveFirebaseAuthUser } = await loadFirestoreDb();
              const resolved = await resolveFirebaseAuthUser(
                fbUser.email,
                fbUser.uid,
                fbUser.displayName
              );
              if (resolved && active) {
                if (resolved.role === 'admin') {
                  const idToken = await fbUser.getIdToken();
                  await loginWithGoogleToken(idToken).catch(() => null);
                }
                setAuthUser((curr) => curr ?? resolved);
              }
            } catch {
              // Allow manual login screen if resolution fails
            }
          } else if (active && !fbUser) {
            setAuthUser((curr) => (curr?.authProvider === 'firebase' ? null : curr));
          }
          if (active) {
            setAuthReady(true);
          }
        });
      })
      .catch(() => {
        if (active) setAuthReady(true);
      });

    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, []);

  const defaultSchoolSemesterKey = normalizeSemesterKey(database.school.semester) || '2';
  const defaultSchoolTahunKey = normalizeTahunPelajaran(database.school.tahunPelajaran) || '2024/2025';

  useEffect(() => {
    if (!dataReady) return;
    if (!loadActiveSemesterPref()) {
      setActiveSemester(defaultSchoolSemesterKey);
    }
    if (!loadActiveTahunPelajaranPref()) {
      setActiveTahunPelajaran(defaultSchoolTahunKey);
    }
  }, [dataReady, defaultSchoolSemesterKey, defaultSchoolTahunKey]);

  const availableSemesters = useMemo(
    () =>
      getAvailableSemesters(
        database.school.semester,
        database.students,
        database.inputRaporEntries
      ),
    [database.school.semester, database.students, database.inputRaporEntries]
  );

  const availableTahunPelajaran = useMemo(
    () =>
      getAvailableTahunPelajaran(
        database.school.tahunPelajaran,
        database.students,
        database.inputRaporEntries
      ),
    [database.school.tahunPelajaran, database.students, database.inputRaporEntries]
  );

  const availableAcademicPeriods = useMemo(
    () =>
      getAvailableAcademicPeriods(
        database.school.semester,
        database.school.tahunPelajaran,
        database.students,
        database.inputRaporEntries
      ),
    [
      database.school.semester,
      database.school.tahunPelajaran,
      database.students,
      database.inputRaporEntries,
    ]
  );

  const currentPeriodKey = makeAcademicPeriodKey(activeSemester, activeTahunPelajaran);
  const currentPeriodLabel = formatAcademicPeriodLabel(activeSemester, activeTahunPelajaran);

  const semesterStudents = useMemo(
    () =>
      database.students.filter((st) =>
        matchesAcademicPeriod(
          st.semester,
          st.tahunPelajaran,
          activeSemester,
          activeTahunPelajaran,
          database.school.semester,
          database.school.tahunPelajaran
        )
      ),
    [
      database.students,
      activeSemester,
      activeTahunPelajaran,
      database.school.semester,
      database.school.tahunPelajaran,
    ]
  );

  const semesterEntries = useMemo(
    () =>
      (database.inputRaporEntries ?? []).filter((entry) =>
        matchesAcademicPeriod(
          entry.semester,
          entry.tahunPelajaran,
          activeSemester,
          activeTahunPelajaran,
          database.school.semester,
          database.school.tahunPelajaran
        )
      ),
    [
      database.inputRaporEntries,
      activeSemester,
      activeTahunPelajaran,
      database.school.semester,
      database.school.tahunPelajaran,
    ]
  );

  const effectiveSchool = useMemo<SchoolConfig>(
    () => ({
      ...database.school,
      semester: activeSemester,
      tahunPelajaran: activeTahunPelajaran,
    }),
    [database.school, activeSemester, activeTahunPelajaran]
  );

  const availableClasses = useMemo(() => {
    const byLower = new Map<string, string>();
    const add = (raw?: string) => {
      const cleaned = (raw ?? '').trim();
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (!byLower.has(key)) byLower.set(key, cleaned);
    };
    add(database.school.kelas);
    for (const c of database.school.classes ?? []) add(c);
    for (const cls of database.classes ?? []) add(cls.name);
    for (const st of semesterStudents) add(st.kelas);
    for (const w of database.waliKelasAccounts ?? []) add(w.className);
    for (const e of semesterEntries) add(e.kelas);
    return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
  }, [
    database.school.kelas,
    database.school.classes,
    database.classes,
    semesterStudents,
    database.waliKelasAccounts,
    semesterEntries,
  ]);

  function handleChangeAcademicPeriod(nextSemesterRaw: string, nextYearRaw?: string) {
    const nextSem = normalizeSemesterKey(nextSemesterRaw);
    if (!nextSem) return;

    const currDb = databaseRef.current;
    const defSem = currDb.school.semester;
    const defYear = currDb.school.tahunPelajaran;

    const nextYear = normalizeTahunPelajaran(nextYearRaw) || activeTahunPelajaran;

    if (nextSem === activeSemester && nextYear === activeTahunPelajaran) return;

    saveActiveAcademicPeriodPref(nextSem, nextYear);
    setActiveSemester(nextSem);
    setActiveTahunPelajaran(nextYear);

    const nextPeriodStudents = currDb.students.filter((st) =>
      matchesAcademicPeriod(st.semester, st.tahunPelajaran, nextSem, nextYear, defSem, defYear)
    );
    setSelectedStudentId((currId) =>
      nextPeriodStudents.some((s) => s.id === currId) ? currId : (nextPeriodStudents[0]?.id ?? '')
    );
    setSelectedClass((currClass) => {
      if (currClass === 'ALL') return 'ALL';
      const classKey = currClass.trim().toLowerCase();
      const hasStudentInClass = nextPeriodStudents.some(
        (s) => (s.kelas || currDb.school.kelas || '').trim().toLowerCase() === classKey
      );
      return hasStudentInClass ? currClass : 'ALL';
    });
  }

  function handleChangeSemester(nextSemesterRaw: string) {
    handleChangeAcademicPeriod(nextSemesterRaw);
  }

  const debounceTimersRef = useRef<Record<string, number>>({});
  const pendingSubjectListRef = useRef<Subject[] | null>(null);
  const subjectsSavePromiseRef = useRef<Promise<void> | null>(null);
  const firestoreUnsubRef = useRef<(() => void) | null>(null);
  const sheetUnsubRef = useRef<(() => void) | null>(null);
  const appsScriptUnsubRef = useRef<(() => void) | null>(null);
  const adminEmailsUnsubRef = useRef<(() => void) | null>(null);
  const databaseRef = useRef<SasDatabase>(database);
  databaseRef.current = database;

  useEffect(() => {
    if (!authUser) {
      firestoreUnsubRef.current?.();
      firestoreUnsubRef.current = null;
      sheetUnsubRef.current?.();
      sheetUnsubRef.current = null;
      appsScriptUnsubRef.current?.();
      appsScriptUnsubRef.current = null;
      adminEmailsUnsubRef.current?.();
      adminEmailsUnsubRef.current = null;
      setAdminEmailInvites([]);
      setDataReady(false);
      setWaliManagedClasses([]);
      setWaliProfiles([]);
      setPendingScoresFlushed(false);
      hasFlushedPendingScoresRef.current = false;
      hasRunOneToManyBackfillRef.current = false;
      lastServerSyncSigRef.current = '';
      lastPulledServerPersonalSigRef.current = '';
      return;
    }

    let cancelled = false;
    setLoadError(null);

    async function syncGoogleSheetConfigFromServer(useCloudAuth: boolean): Promise<GoogleSheetLinkConfig | null> {
      try {
        const res = useCloudAuth
          ? await runWithAdminServerAuth(() => fetchGoogleSheetConfigApi())
          : await fetchGoogleSheetConfigApi();
        if (cancelled) return null;
        if (res.googleSheetConfig) {
          hasCheckedSheetMigrationRef.current = true;
          setGoogleSheetConfig(res.googleSheetConfig);
          const { saveGoogleSheetConfig } = await loadGoogleSheetsDb();
          saveGoogleSheetConfig(res.googleSheetConfig);
          return res.googleSheetConfig;
        }
        if (!hasCheckedSheetMigrationRef.current) {
          hasCheckedSheetMigrationRef.current = true;
          const { getSavedGoogleSheetConfig } = await loadGoogleSheetsDb();
          const localConfig = getSavedGoogleSheetConfig();
          if (localConfig && !cancelled) {
            setGoogleSheetConfig(localConfig);
            await (useCloudAuth
              ? runWithAdminServerAuth(() => saveGoogleSheetConfigApi(localConfig))
              : saveGoogleSheetConfigApi(localConfig)
            ).catch(() => {});
            return localConfig;
          }
          if (!cancelled) {
            setGoogleSheetConfig(null);
          }
        }
      } catch {
        if (cancelled) return null;
        const { getSavedGoogleSheetConfig } = await loadGoogleSheetsDb();
        const localConfig = getSavedGoogleSheetConfig();
        if (!cancelled) setGoogleSheetConfig(localConfig);
        return localConfig;
      }
      return null;
    }

    async function syncAppsScriptConfigFromServer(useCloudAuth: boolean): Promise<void> {
      try {
        const localCfg = loadAppsScriptConfig();
        const res = useCloudAuth
          ? await runWithAdminServerAuth(() => fetchAppsScriptConfigApi())
          : await fetchAppsScriptConfigApi();
        if (cancelled) return;
        if (res.appsScriptConfig?.webAppUrl) {
          if (!localCfg) {
            setAppsScriptConfig(res.appsScriptConfig);
            saveAppsScriptConfig(res.appsScriptConfig);
          } else if (
            localCfg.webAppUrl !== res.appsScriptConfig.webAppUrl ||
            localCfg.secretKey !== res.appsScriptConfig.secretKey ||
            localCfg.autoSyncEnabled !== res.appsScriptConfig.autoSyncEnabled
          ) {
            // Keep server in sync with Admin's latest local Apps Script config
            await (useCloudAuth
              ? runWithAdminServerAuth(() => saveAppsScriptConfigApi(localCfg))
              : saveAppsScriptConfigApi(localCfg)
            ).catch(() => {});
          }
          return;
        }
        if (localCfg) {
          await (useCloudAuth
            ? runWithAdminServerAuth(() => saveAppsScriptConfigApi(localCfg))
            : saveAppsScriptConfigApi(localCfg)
          ).catch(() => {});
        }
      } catch {
        // Non-fatal: server relay simply uses whatever is persisted once reachable
      }
    }

    async function loadWorkspace() {
      try {
        if (authUser?.authProvider === 'firebase') {
          const [
            {
              ensureFirestoreSeeded,
              subscribeAdminDatabase,
              subscribeAdminEmailsFirestore,
              subscribeInputRaporDatabase,
              subscribeTeacherDatabase,
              subscribeWaliKelasDatabase,
            },
            {
              clearAppsScriptConfigFirestore,
              saveAppsScriptConfigFirestore,
              saveGoogleSheetConfigFirestore,
              subscribeAppsScriptConfigFirestore,
              subscribeGoogleSheetConfigFirestore,
            },
          ] = await Promise.all([loadFirestoreDb(), loadGoogleSheetCloudLink()]);
          if (cancelled) return;

          if (authUser.role === 'admin') {
            const localSeed = await fetchAdminBootstrap().catch(() => null);
            await ensureFirestoreSeeded(localSeed ?? DEFAULT_DATABASE);
            if (cancelled) return;
            firestoreUnsubRef.current?.();
            sheetUnsubRef.current?.();
            appsScriptUnsubRef.current?.();
            adminEmailsUnsubRef.current?.();
            adminEmailsUnsubRef.current = null;
            hasCheckedSheetMigrationRef.current = false;
            hasCheckedAppsScriptMigrationRef.current = false;

            firestoreUnsubRef.current = subscribeAdminDatabase(
              DEFAULT_DATABASE,
              (nextDb) => {
                if (cancelled) return;
                setDatabase(nextDb);
                setSelectedStudentId((curr) =>
                  curr && nextDb.students.some((s) => s.id === curr)
                    ? curr
                    : (nextDb.students[0]?.id ?? '')
                );
                setDataReady(true);
              },
              (err) => {
                if (!cancelled) {
                  setLoadError(err instanceof Error ? err.message : 'Gagal sinkronisasi database Cloud.');
                }
              }
            );

            sheetUnsubRef.current = subscribeGoogleSheetConfigFirestore(
              async (cloudConfig) => {
                if (cancelled) return;
                if (cloudConfig) {
                  hasCheckedSheetMigrationRef.current = true;
                  setGoogleSheetConfig(cloudConfig);
                  const { saveGoogleSheetConfig } = await loadGoogleSheetsDb();
                  saveGoogleSheetConfig(cloudConfig);
                  return;
                }
                if (!hasCheckedSheetMigrationRef.current) {
                  hasCheckedSheetMigrationRef.current = true;
                  const existingFallback = await syncGoogleSheetConfigFromServer(true);
                  if (existingFallback && !cancelled) {
                    await saveGoogleSheetConfigFirestore(existingFallback).catch(() => {});
                  }
                  return;
                }
                setGoogleSheetConfig(null);
                const { saveGoogleSheetConfig } = await loadGoogleSheetsDb();
                saveGoogleSheetConfig(null);
              },
              () => {
                if (!cancelled) {
                  void syncGoogleSheetConfigFromServer(true);
                }
              }
            );

            void clearAppsScriptConfigFirestore;
            appsScriptUnsubRef.current = subscribeAppsScriptConfigFirestore(
              async (cloudCfg) => {
                if (cancelled) return;
                if (cloudCfg?.webAppUrl) {
                  hasCheckedAppsScriptMigrationRef.current = true;
                  setAppsScriptConfig(cloudCfg);
                  saveAppsScriptConfig(cloudCfg);
                  // Immediately mirror to Express server so personal accounts on this host relay to Google Sheets
                  await runWithAdminServerAuth(() => saveAppsScriptConfigApi(cloudCfg)).catch(
                    () => {}
                  );
                  return;
                }
                if (!hasCheckedAppsScriptMigrationRef.current) {
                  hasCheckedAppsScriptMigrationRef.current = true;
                  const localCfg = loadAppsScriptConfig();
                  if (localCfg?.webAppUrl) {
                    setAppsScriptConfig(localCfg);
                    await saveAppsScriptConfigFirestore(localCfg).catch(() => {});
                    await runWithAdminServerAuth(() => saveAppsScriptConfigApi(localCfg)).catch(
                      () => {}
                    );
                    return;
                  }
                  const serverRes = await runWithAdminServerAuth(() =>
                    fetchAppsScriptConfigApi()
                  ).catch(() => null);
                  if (serverRes?.appsScriptConfig?.webAppUrl && !cancelled) {
                    setAppsScriptConfig(serverRes.appsScriptConfig);
                    saveAppsScriptConfig(serverRes.appsScriptConfig);
                    await saveAppsScriptConfigFirestore(serverRes.appsScriptConfig).catch(() => {});
                    return;
                  }
                  return;
                }
                setAppsScriptConfig(null);
                saveAppsScriptConfig(null);
              },
              () => {
                if (!cancelled) {
                  void syncAppsScriptConfigFromServer(true);
                }
              }
            );

            adminEmailsUnsubRef.current = subscribeAdminEmailsFirestore(
              (invites) => {
                if (!cancelled) setAdminEmailInvites(invites);
              },
              () => {
                // Ignore transient list errors for adminEmails
              }
            );
            return;
          }

          if (authUser.role === 'walikelas') {
            const email = authUser.email || authUser.username;
            firestoreUnsubRef.current?.();
            firestoreUnsubRef.current = subscribeWaliKelasDatabase(
              email,
              DEFAULT_DATABASE,
              ({ db: nextDb, managedClasses, waliProfiles: profiles }) => {
                if (cancelled) return;
                setDatabase(nextDb);
                setWaliManagedClasses(managedClasses);
                setWaliProfiles(profiles);
                setSelectedStudentId((curr) =>
                  curr && nextDb.students.some((s) => s.id === curr)
                    ? curr
                    : (nextDb.students[0]?.id ?? '')
                );
                setDataReady(true);
              },
              (err) => {
                if (!cancelled) {
                  setLoadError(err instanceof Error ? err.message : 'Gagal memuat data Wali Kelas.');
                }
              }
            );
            return;
          }

          if (authUser.role === 'input_rapor') {
            firestoreUnsubRef.current?.();
            firestoreUnsubRef.current = subscribeInputRaporDatabase(
              DEFAULT_DATABASE,
              (nextDb) => {
                if (cancelled) return;
                setDatabase(nextDb);
                setDataReady(true);
              },
              (err) => {
                if (!cancelled) {
                  setLoadError(
                    err instanceof Error ? err.message : 'Gagal memuat data Input Data Rapor Jadi.'
                  );
                }
              },
              authUser.accountId
            );
            return;
          }

          const email = authUser.email || authUser.username;
          firestoreUnsubRef.current?.();
          firestoreUnsubRef.current = subscribeTeacherDatabase(
            email,
            DEFAULT_DATABASE,
            (nextDb) => {
              if (cancelled) return;
              setDatabase(nextDb);
              setDataReady(true);
            },
            (err) => {
              if (!cancelled) {
                setLoadError(err instanceof Error ? err.message : 'Gagal memuat data Guru.');
              }
            }
          );
          return;
        }

        // Legacy / Local server mode
        if (authUser?.role === 'admin') {
          const data = await fetchAdminBootstrap();
          if (cancelled) return;
          setDatabase(data);
          setSelectedStudentId((curr) =>
            curr && data.students.some((s) => s.id === curr) ? curr : (data.students[0]?.id ?? '')
          );
          hasCheckedSheetMigrationRef.current = false;
          void syncGoogleSheetConfigFromServer(false);
          void syncAppsScriptConfigFromServer(false);
        } else if (authUser?.role === 'walikelas') {
          const data = await fetchWaliKelasWorkspace();
          if (cancelled) return;
          setDatabase({
            school: data.school,
            subjects: data.subjects,
            students: data.students,
            printOptions: data.printOptions,
          });
          setWaliManagedClasses(data.managedClasses);
          setWaliProfiles(data.waliProfiles);
          setSelectedStudentId(data.students[0]?.id ?? '');
        } else if (authUser?.role === 'input_rapor') {
          const data = await fetchInputRaporWorkspace();
          if (cancelled) return;
          setDatabase({
            school: data.school,
            subjects: data.subjects,
            students: data.students,
            printOptions: data.printOptions ?? DEFAULT_DATABASE.printOptions,
            waliKelasAccounts: data.waliKelasAccounts,
            inputRaporEntries: data.inputRaporEntries ?? [],
          });
        } else {
          const data = await fetchTeacherWorkspace();
          if (cancelled) return;
          setDatabase({
            school: data.school,
            subjects: data.subjects,
            students: data.students,
            printOptions: DEFAULT_DATABASE.printOptions,
          });
        }
        setDataReady(true);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Gagal memuat data.');
        }
      }
    }

    void loadWorkspace();
    let refreshIntervalId: number | undefined;
    let onFocusRefresh: (() => void) | undefined;

    if (authUser?.authProvider !== 'firebase' && authUser) {
      const refreshServerWorkspace = async () => {
        try {
          if (authUser.role === 'admin') {
            const data = await fetchAdminBootstrap();
            if (cancelled) return;
            setDatabase(data);
          } else if (authUser.role === 'walikelas') {
            const data = await fetchWaliKelasWorkspace();
            if (cancelled) return;
            setDatabase({
              school: data.school,
              subjects: data.subjects,
              students: data.students,
              printOptions: data.printOptions,
            });
            setWaliManagedClasses(data.managedClasses);
            setWaliProfiles(data.waliProfiles);
          } else if (authUser.role === 'input_rapor') {
            const data = await fetchInputRaporWorkspace();
            if (cancelled) return;
            setDatabase({
              school: data.school,
              subjects: data.subjects,
              students: data.students,
              printOptions: data.printOptions ?? DEFAULT_DATABASE.printOptions,
              waliKelasAccounts: data.waliKelasAccounts,
              inputRaporEntries: data.inputRaporEntries ?? [],
            });
          } else {
            const data = await fetchTeacherWorkspace();
            if (cancelled) return;
            setDatabase({
              school: data.school,
              subjects: data.subjects,
              students: data.students,
              printOptions: DEFAULT_DATABASE.printOptions,
            });
          }
        } catch {
          // Ignore transient polling failures
        }
      };
      refreshIntervalId = window.setInterval(() => {
        void refreshServerWorkspace();
      }, 20000);
      onFocusRefresh = () => {
        void refreshServerWorkspace();
      };
      window.addEventListener('focus', onFocusRefresh);
    }

    return () => {
      cancelled = true;
      if (refreshIntervalId !== undefined) window.clearInterval(refreshIntervalId);
      if (onFocusRefresh) window.removeEventListener('focus', onFocusRefresh);
      firestoreUnsubRef.current?.();
      firestoreUnsubRef.current = null;
      sheetUnsubRef.current?.();
      sheetUnsubRef.current = null;
      adminEmailsUnsubRef.current?.();
      adminEmailsUnsubRef.current = null;
    };
  }, [authUser]);

  // Flush any teacher/operator entries submitted via username/password portal into Cloud Firestore,
  // then keep Express store snapshot aligned so password-logged-in users see live Cloud data across devices.
  useEffect(() => {
    if (!isCloudMode || authUser?.role !== 'admin' || !dataReady) return;

    let cancelled = false;
    async function flushPendingTeacherScores(): Promise<void> {
      if (flushInFlightRef.current) {
        if (flushPromiseRef.current) await flushPromiseRef.current.catch(() => null);
        return;
      }
      if (cancelled) return;
      flushInFlightRef.current = true;
      const runFlush = (async () => {
      try {
        const { auth: fbAuth } = await loadFirebaseAuth();
        if (!fbAuth.currentUser || !fbAuth.currentUser.emailVerified || cancelled) return;

        const hasToken = await ensureServerAdminToken(false).catch(() => false);
        if (!hasToken || cancelled || !fbAuth.currentUser || !fbAuth.currentUser.emailVerified) return;

        const { pending } = await fetchPendingTeacherScoresApi();
        if (cancelled) return;

        if (pending.length > 0) {
          const currentDb = databaseRef.current;
          const validStudents = new Set(currentDb.students.map((s) => s.id));
          const validSubjects = new Set(currentDb.subjects.map((s) => s.id));
          const groupedBySubject = new Map<string, Array<{ studentId: string; scores: number[] }>>();
          const processedAck: Array<{ studentId: string; subjectId: string; updatedAt: string }> = [];

          for (const item of pending) {
            if (!validStudents.has(item.studentId) || !validSubjects.has(item.subjectId)) {
              processedAck.push({
                studentId: item.studentId,
                subjectId: item.subjectId,
                updatedAt: item.updatedAt,
              });
              continue;
            }
            const list = groupedBySubject.get(item.subjectId) ?? [];
            list.push({ studentId: item.studentId, scores: item.scores });
            groupedBySubject.set(item.subjectId, list);
            processedAck.push({
              studentId: item.studentId,
              subjectId: item.subjectId,
              updatedAt: item.updatedAt,
            });
          }

          if (groupedBySubject.size > 0) {
            const { batchSaveTeacherScoresFirestore } = await loadFirestoreDb();
            for (const [subjectId, updates] of groupedBySubject.entries()) {
              if (cancelled) return;
              await batchSaveTeacherScoresFirestore(subjectId, updates, currentDb);
            }
          }

          if (processedAck.length > 0 && !cancelled) {
            await ackPendingTeacherScoresApi(processedAck).catch(() => null);
          }
        }

        const { pending: pendingNotes } = await fetchPendingWaliNotesApi();
        if (cancelled) return;

        if (pendingNotes.length > 0) {
          const currentDb = databaseRef.current;
          const validStudents = new Set(currentDb.students.map((s) => s.id));
          const processedNoteAck: Array<{ studentId: string; updatedAt: string }> = [];
          const { updateWaliStudentNotesFirestore } = await loadFirestoreDb();

          for (const item of pendingNotes) {
            if (cancelled) return;
            if (validStudents.has(item.studentId)) {
              await updateWaliStudentNotesFirestore(item.studentId, {
                attendance: item.attendance,
                catatan: item.catatan,
              });
            }
            processedNoteAck.push({
              studentId: item.studentId,
              updatedAt: item.updatedAt,
            });
          }

          if (processedNoteAck.length > 0 && !cancelled) {
            await ackPendingWaliNotesApi(processedNoteAck).catch(() => null);
          }
        }

        const { pending: pendingInputRapor } = await fetchPendingInputRaporStudentsApi();
        if (cancelled) return;

        if (pendingInputRapor.length > 0) {
          const currentDb = databaseRef.current;
          const processedInputAck: Array<{ studentId: string; updatedAt: string }> = [];
          const { updateStudentFirestore } = await loadFirestoreDb();

          for (const item of pendingInputRapor) {
            if (cancelled) return;
            try {
              const matchedAcc = (currentDb.inputRaporAccounts ?? []).find(
                (acc) =>
                  (item.accountId && acc.id === item.accountId) ||
                  (item.username && acc.username.toLowerCase() === item.username.toLowerCase()) ||
                  (item.student.lastInputByAccountId && acc.id === item.student.lastInputByAccountId)
              );
              const operatorAccount = matchedAcc
                ? {
                    id: matchedAcc.id,
                    username: matchedAcc.username,
                    fullName: matchedAcc.fullName || item.displayName || matchedAcc.username,
                  }
                : item.accountId && item.username
                  ? {
                      id: item.accountId,
                      username: item.username,
                      fullName: item.displayName || item.username,
                    }
                  : undefined;

              const normalizedRaporSubjects = resolveRaporAkhirSubjects(currentDb.subjects);
              const seenSubIds = new Set(currentDb.subjects.map((s) => s.id));
              const mergedDbForSync: SasDatabase = {
                ...currentDb,
                subjects: [
                  ...currentDb.subjects,
                  ...normalizedRaporSubjects.filter((s) => !seenSubIds.has(s.id)),
                ],
              };

              await updateStudentFirestore(
                item.student,
                mergedDbForSync,
                operatorAccount ? { operatorAccount, source: 'sync' } : undefined
              );
              processedInputAck.push({
                studentId: item.student.id,
                updatedAt: item.updatedAt,
              });
            } catch (itemErr) {
              console.warn(`Gagal menarik siswa akun personal (${item.student.id}):`, itemErr);
            }
          }

          if (processedInputAck.length > 0 && !cancelled) {
            await ackPendingInputRaporStudentsApi(processedInputAck).catch(() => null);
          }
        }

        // Pull server snapshot once on load, and automatically again whenever a new personal
        // entry arrives on the Express server, so Admin always pulls every synced record.
        if (!cancelled) {
          const serverSnapshot = await fetchAdminBootstrap().catch(() => null);
          const serverPersonalSig = serverSnapshot
            ? JSON.stringify(
                (serverSnapshot.inputRaporEntries ?? []).map((e) => [
                  e.accountId,
                  e.studentId,
                  e.updatedAt ?? '',
                  e.filledSubjectsCount,
                ])
              )
            : '';
          const shouldRunReconcile =
            !hasRunOneToManyBackfillRef.current ||
            (Boolean(serverSnapshot) &&
              serverPersonalSig !== lastPulledServerPersonalSigRef.current &&
              (serverSnapshot?.inputRaporEntries?.length ?? 0) > 0);
          if (shouldRunReconcile && !cancelled) {
            const { auth: fbAuth } = await loadFirebaseAuth();
            if (!fbAuth.currentUser || !fbAuth.currentUser.emailVerified || cancelled) return;
            hasRunOneToManyBackfillRef.current = true;
            try {
              const { syncAndBackfillOneToManyFirestore } = await loadFirestoreDb();
              const summary = await syncAndBackfillOneToManyFirestore(
                databaseRef.current,
                serverSnapshot ?? undefined
              );
              if (!cancelled && summary.mergedDb) {
                setDatabase(summary.mergedDb);
              }
              if (serverSnapshot) {
                lastPulledServerPersonalSigRef.current = serverPersonalSig;
              }
            } catch (err) {
              hasRunOneToManyBackfillRef.current = false;
              console.warn('Backfill & tarik data akun personal Firestore gagal:', err);
            }
          }
        }

        if (!cancelled && !hasFlushedPendingScoresRef.current) {
          hasFlushedPendingScoresRef.current = true;
          setPendingScoresFlushed(true);
        }
      } catch (err) {
        console.warn('Sinkronisasi antrean nilai gagal:', err);
      } finally {
        flushInFlightRef.current = false;
        flushPromiseRef.current = null;
      }
      })();
      flushPromiseRef.current = runFlush;
      await runFlush;
    }

    flushPendingNowRef.current = flushPendingTeacherScores;
    void flushPendingTeacherScores();
    const intervalId = window.setInterval(() => {
      void flushPendingTeacherScores();
    }, 15000);
    const onFocus = () => {
      void flushPendingTeacherScores();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      flushPendingNowRef.current = null;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [isCloudMode, authUser?.role, dataReady]);

  useEffect(() => {
    if (!isCloudMode || authUser?.role !== 'admin' || !dataReady) return;
    if (
      activeTab === 'beranda' ||
      activeTab === 'cetak' ||
      activeTab === 'rekap' ||
      activeTab === 'input_rapor' ||
      activeTab === 'rapor' ||
      activeTab === 'erapor_k13' ||
      activeTab === 'identitas_siswa' ||
      activeTab === 'akun_input_rapor' ||
      activeTab === 'kelas' ||
      activeTab === 'siswa'
    ) {
      void flushPendingNowRef.current?.();
    }
  }, [activeTab, isCloudMode, authUser?.role, dataReady]);

  // Automatic debounced sync of ALL app data to Google Sheets via Apps Script Web App
  useEffect(() => {
    if (!dataReady || authUser?.role !== 'admin') return;
    if (!appsScriptConfig?.autoSyncEnabled || !appsScriptConfig.webAppUrl) {
      lastAppsScriptSigRef.current = '';
      return;
    }

    const sig = computeDatabaseSignature(database);
    // Avoid redundant immediate sync on initial mount if already synced before
    if (!lastAppsScriptSigRef.current) {
      lastAppsScriptSigRef.current = sig;
      return;
    }
    if (sig === lastAppsScriptSigRef.current) return;

    const timer = window.setTimeout(async () => {
      if (appsScriptSyncInFlightRef.current) return;
      appsScriptSyncInFlightRef.current = true;
      try {
        const res = await syncDatabaseToAppsScript(appsScriptConfig, databaseRef.current, 'auto');
        lastAppsScriptSigRef.current = computeDatabaseSignature(databaseRef.current);
        setAppsScriptConfig((prev) => {
          if (!prev) return null;
          const next: AppsScriptConfig = {
            ...prev,
            spreadsheetTitle: res.spreadsheetTitle || prev.spreadsheetTitle,
            spreadsheetUrl: res.spreadsheetUrl || prev.spreadsheetUrl,
            lastSyncedAt: res.syncedAt || new Date().toISOString(),
            lastSyncSummary: `${res.counts.students} siswa · ${res.counts.subjects} mapel · ${res.counts.sumatifEntries + res.counts.finalEntries} entri nilai`,
            lastSyncError: null,
          };
          saveAppsScriptConfig(next);
          return next;
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal update otomatis ke Google Sheets.';
        setAppsScriptConfig((prev) => {
          if (!prev) return null;
          const next: AppsScriptConfig = { ...prev, lastSyncError: msg };
          saveAppsScriptConfig(next);
          return next;
        });
      } finally {
        appsScriptSyncInFlightRef.current = false;
      }
    }, 3500);

    return () => window.clearTimeout(timer);
  }, [dataReady, authUser?.role, database, appsScriptConfig?.autoSyncEnabled, appsScriptConfig?.webAppUrl, appsScriptConfig?.secretKey]);

  useEffect(() => {
    if (!isCloudMode || authUser?.role !== 'admin' || !dataReady || !pendingScoresFlushed) {
      return;
    }

    const sig = JSON.stringify({
      school: database.school,
      printOptions: database.printOptions,
      subjects: database.subjects,
      students: database.students,
      waliKelasAccounts: database.waliKelasAccounts ?? [],
      inputRaporAccounts: database.inputRaporAccounts ?? [],
      inputRaporEntries: database.inputRaporEntries ?? [],
    });
    if (sig === lastServerSyncSigRef.current) return;

    const timer = window.setTimeout(async () => {
      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (!hasToken) return;
      try {
        await restoreDatabaseApi(databaseRef.current);
        lastServerSyncSigRef.current = sig;
      } catch {
        // Non-blocking best-effort mirror to local Express server
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [isCloudMode, authUser?.role, dataReady, pendingScoresFlushed, database]);

  const selectedStudent =
    semesterStudents.find((s) => s.id === selectedStudentId) ?? semesterStudents[0];

  function scheduleDebouncedTask(key: string, task: () => Promise<void>) {
    if (debounceTimersRef.current[key]) {
      window.clearTimeout(debounceTimersRef.current[key]);
    }
    debounceTimersRef.current[key] = window.setTimeout(() => {
      void task();
    }, 350);
  }

  function handleUpdateStudent(updated: Student) {
    setDatabase((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === updated.id ? updated : s)),
    }));
    scheduleDebouncedTask(`student_${updated.id}`, async () => {
      if (isCloudMode) {
        const { updateStudentFirestore } = await loadFirestoreDb();
        await updateStudentFirestore(updated, databaseRef.current);
      } else {
        await updateStudentApi(updated);
      }
    });
  }

  async function flushPendingSubjectsSave() {
    if (debounceTimersRef.current.subjects_list) {
      window.clearTimeout(debounceTimersRef.current.subjects_list);
      delete debounceTimersRef.current.subjects_list;
    }
    const pendingSubjects = pendingSubjectListRef.current;
    if (pendingSubjects) {
      pendingSubjectListRef.current = null;
      const runSave = (async () => {
        if (isCloudMode) {
          const { saveSubjectsListFirestore } = await loadFirestoreDb();
          await saveSubjectsListFirestore(pendingSubjects, databaseRef.current);
          const hasToken = await ensureServerAdminToken(false).catch(() => false);
          if (hasToken) {
            await saveSubjectsListApi(pendingSubjects).catch(() => null);
          }
        } else {
          const res = await saveSubjectsListApi(pendingSubjects);
          setDatabase((prev) => ({ ...prev, subjects: res.subjects }));
        }
      })();
      subjectsSavePromiseRef.current = runSave;
      try {
        await runSave;
      } finally {
        if (subjectsSavePromiseRef.current === runSave) {
          subjectsSavePromiseRef.current = null;
        }
      }
      return;
    }
    if (subjectsSavePromiseRef.current) {
      await subjectsSavePromiseRef.current;
    }
  }

  async function handleSaveStudentNow(updated: Student) {
    const key = `student_${updated.id}`;
    if (debounceTimersRef.current[key]) {
      window.clearTimeout(debounceTimersRef.current[key]);
      delete debounceTimersRef.current[key];
    }
    await flushPendingSubjectsSave();
    setDatabase((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === updated.id ? updated : s)),
    }));
    if (isCloudMode) {
      const { updateStudentFirestore } = await loadFirestoreDb();
      await updateStudentFirestore(updated, databaseRef.current);
    } else {
      await updateStudentApi(updated);
    }
  }

  async function handleAddStudent(studentData: Omit<Student, 'id'>) {
    await flushPendingSubjectsSave();
    const taggedData: Omit<Student, 'id'> = {
      ...studentData,
      semester: studentData.semester?.trim() || activeSemester,
      tahunPelajaran: studentData.tahunPelajaran?.trim() || activeTahunPelajaran,
    };
    if (isCloudMode) {
      const { addStudentFirestore } = await loadFirestoreDb();
      const created = await addStudentFirestore(taggedData, databaseRef.current);
      setSelectedStudentId(created.id);
      setActiveTab('siswa');
      return;
    }
    const res = await addStudentApi(taggedData);
    setDatabase((prev) => {
      const nextClasses = Array.from(
        new Set(
          [...(prev.school.classes ?? [prev.school.kelas]), res.student.kelas].filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b));
      return {
        ...prev,
        school: { ...prev.school, classes: nextClasses },
        students: [...prev.students, res.student],
      };
    });
    setSelectedStudentId(res.student.id);
    setActiveTab('siswa');
  }

  async function handleCreateStudentReport(studentData: Omit<Student, 'id'>): Promise<Student> {
    await flushPendingSubjectsSave();
    const taggedData: Omit<Student, 'id'> = {
      ...studentData,
      semester: studentData.semester?.trim() || activeSemester,
      tahunPelajaran: studentData.tahunPelajaran?.trim() || activeTahunPelajaran,
    };
    if (isCloudMode) {
      const { addStudentFirestore } = await loadFirestoreDb();
      const created = await addStudentFirestore(taggedData, databaseRef.current);
      setSelectedStudentId(created.id);
      return created;
    }
    const res = await addStudentApi(taggedData);
    setDatabase((prev) => {
      const nextClasses = Array.from(
        new Set(
          [...(prev.school.classes ?? [prev.school.kelas]), res.student.kelas].filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b));
      return {
        ...prev,
        school: { ...prev.school, classes: nextClasses },
        students: [...prev.students, res.student],
      };
    });
    setSelectedStudentId(res.student.id);
    return res.student;
  }

  async function handleDeleteStudent(studentId: string) {
    if (isCloudMode) {
      const { deleteStudentFirestore } = await loadFirestoreDb();
      await deleteStudentFirestore(
        studentId,
        databaseRef.current.subjects.map((s) => s.id),
        (databaseRef.current.inputRaporAccounts ?? []).map((a) => a.id)
      );
      if (selectedStudentId === studentId) {
        const remaining = databaseRef.current.students.filter((s) => s.id !== studentId);
        setSelectedStudentId(remaining[0]?.id ?? '');
      }
      return;
    }
    await deleteStudentApi(studentId);
    setDatabase((prev) => {
      const remaining = prev.students.filter((s) => s.id !== studentId);
      if (selectedStudentId === studentId) {
        setSelectedStudentId(remaining[0]?.id ?? '');
      }
      return { ...prev, students: remaining };
    });
  }

  function handleUpdateStudents(updatedStudents: Student[]) {
    const prevStudents = database.students;
    const updatedById = new Map(updatedStudents.map((s) => [s.id, s]));
    setDatabase((prev) => ({
      ...prev,
      students: prev.students.map((s) => updatedById.get(s.id) ?? s),
    }));

    for (const nextStudent of updatedStudents) {
      const oldStudent = prevStudents.find((s) => s.id === nextStudent.id);
      if (!oldStudent) continue;
      for (const subj of database.subjects) {
        const oldArr = oldStudent.scores[subj.id] ?? [];
        const nextArr = nextStudent.scores[subj.id] ?? [];
        if (JSON.stringify(oldArr) !== JSON.stringify(nextArr)) {
          scheduleDebouncedTask(`score_${nextStudent.id}_${subj.id}`, async () => {
            if (isCloudMode) {
              const { saveStudentSubjectScoreFirestore } = await loadFirestoreDb();
              await saveStudentSubjectScoreFirestore(
                nextStudent.id,
                subj.id,
                nextArr,
                databaseRef.current
              );
            } else {
              await saveTeacherSubjectScoreApi(nextStudent.id, subj.id, nextArr);
            }
          });
        }
      }
    }
  }

  function handleUpdateSchool(nextSchool: SchoolConfig) {
    const prevSem = normalizeSemesterKey(databaseRef.current.school.semester);
    const nextSem = normalizeSemesterKey(nextSchool.semester);
    if (nextSem && nextSem !== prevSem) {
      saveActiveSemesterPref(nextSem);
      setActiveSemester(nextSem);
    }
    const prevYear = normalizeTahunPelajaran(databaseRef.current.school.tahunPelajaran);
    const nextYear = normalizeTahunPelajaran(nextSchool.tahunPelajaran);
    if (nextYear && nextYear !== prevYear) {
      saveActiveTahunPelajaranPref(nextYear);
      setActiveTahunPelajaran(nextYear);
    }
    setDatabase((prev) => ({ ...prev, school: nextSchool }));
    scheduleDebouncedTask('school_settings', async () => {
      if (isCloudMode) {
        const { saveSchoolConfigFirestore } = await loadFirestoreDb();
        const curr = databaseRef.current;
        await saveSchoolConfigFirestore(nextSchool, curr.printOptions, {
          students: curr.students,
          waliKelasAccounts: curr.waliKelasAccounts,
          existingClasses: curr.classes,
        });
      } else {
        await saveSchoolConfigApi(nextSchool, databaseRef.current.printOptions);
      }
    });
  }

  async function handleSaveSchoolNow(nextSchool: SchoolConfig) {
    if (debounceTimersRef.current.school_settings) {
      window.clearTimeout(debounceTimersRef.current.school_settings);
      delete debounceTimersRef.current.school_settings;
    }
    const normalizedName = getAppName(nextSchool.appName);
    const cleanedSchool: SchoolConfig = {
      ...nextSchool,
      appName: normalizedName,
      appLogoUrl: sanitizeAppLogoUrl(nextSchool.appLogoUrl),
      appLogoPreset: sanitizeAppLogoPreset(nextSchool.appLogoPreset),
      appLogoColor: sanitizeAppLogoColor(nextSchool.appLogoColor),
    };
    const prevSem = normalizeSemesterKey(databaseRef.current.school.semester);
    const nextSem = normalizeSemesterKey(cleanedSchool.semester);
    if (nextSem && nextSem !== prevSem) {
      saveActiveSemesterPref(nextSem);
      setActiveSemester(nextSem);
    }
    const prevYear = normalizeTahunPelajaran(databaseRef.current.school.tahunPelajaran);
    const nextYear = normalizeTahunPelajaran(cleanedSchool.tahunPelajaran);
    if (nextYear && nextYear !== prevYear) {
      saveActiveTahunPelajaranPref(nextYear);
      setActiveTahunPelajaran(nextYear);
    }
    setDatabase((prev) => ({ ...prev, school: cleanedSchool }));
    cacheAppBrand({
      appName: normalizedName,
      appLogoUrl: cleanedSchool.appLogoUrl,
      appLogoPreset: cleanedSchool.appLogoPreset,
      appLogoColor: cleanedSchool.appLogoColor,
    });
    if (isCloudMode) {
      const { saveSchoolConfigFirestore } = await loadFirestoreDb();
      const curr = databaseRef.current;
      await saveSchoolConfigFirestore(cleanedSchool, curr.printOptions, {
        students: curr.students,
        waliKelasAccounts: curr.waliKelasAccounts,
        existingClasses: curr.classes,
      });
    } else {
      await saveSchoolConfigApi(cleanedSchool, databaseRef.current.printOptions);
    }
  }

  async function handleUploadBrandLogo(pngDataUrl: string): Promise<string> {
    const safeDataUrl = sanitizeAppLogoUrl(pngDataUrl);
    let resolvedLogoUrl = safeDataUrl;

    // Best-effort mirror to Express local disk for legacy /api/brand/logo route
    const serverUpload = await (isCloudMode
      ? runWithAdminServerAuth(() => uploadBrandLogoApi(pngDataUrl))
      : uploadBrandLogoApi(pngDataUrl)
    ).catch(() => null);

    if (!resolvedLogoUrl && serverUpload?.logoUrl) {
      resolvedLogoUrl = serverUpload.logoUrl;
    }
    if (!resolvedLogoUrl) {
      throw new Error('Format logo tidak valid atau terlalu besar.');
    }

    await handleSaveSchoolNow({
      ...databaseRef.current.school,
      appLogoUrl: resolvedLogoUrl,
    });
    return resolvedLogoUrl;
  }

  async function handleClearUploadedLogo(): Promise<void> {
    if (isCloudMode) {
      await runWithAdminServerAuth(() => deleteBrandLogoApi()).catch(() => null);
    } else {
      await deleteBrandLogoApi().catch(() => null);
    }
    await handleSaveSchoolNow({
      ...databaseRef.current.school,
      appLogoUrl: '',
    });
  }

  function openRenameAppModal() {
    setRenameDraft(appName);
    setRenameError(null);
    setRenameModalOpen(true);
  }

  // One-shot cross-account logo synchronization:
  // - Admin migrates any existing local /api/brand/logo into Firestore settings/school & publicBranding/app
  // - Personal/non-admin accounts pull publicBranding/app so every portal and login page shows the same logo
  useEffect(() => {
    if (!authUser || !dataReady || hasSyncedPublicBrandingRef.current) return;
    hasSyncedPublicBrandingRef.current = true;
    let active = true;

    async function readExistingServerLogoAsDataUrl(srcUrl: string): Promise<string> {
      try {
        const resp = await fetch(srcUrl, { cache: 'no-store' });
        if (!resp.ok) return '';
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('image/')) return '';
        const blob = await resp.blob();
        if (blob.size < 24 || blob.size > 512 * 1024) return '';
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(blob);
        });
        const clean = sanitizeAppLogoUrl(dataUrl);
        if (clean) return clean;

        // Compress via canvas if raw PNG exceeds Firestore inline cap
        const objUrl = URL.createObjectURL(blob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('load failed'));
            el.src = objUrl;
          });
          const canvas = document.createElement('canvas');
          canvas.width = 192;
          canvas.height = 192;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          const scale = Math.min(192 / Math.max(1, img.width), 192 / Math.max(1, img.height));
          const dw = Math.round(img.width * scale);
          const dh = Math.round(img.height * scale);
          ctx.drawImage(img, Math.round((192 - dw) / 2), Math.round((192 - dh) / 2), dw, dh);
          const webp = canvas.toDataURL('image/webp', 0.84);
          return sanitizeAppLogoUrl(webp) || sanitizeAppLogoUrl(canvas.toDataURL('image/png'));
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      } catch {
        return '';
      }
    }

    (async () => {
      try {
        const { fetchPublicBrandingFirestore, syncPublicBrandingFirestore } =
          await loadFirestoreDb();
        const currentSchool = databaseRef.current.school;
        const cloudBrand = await fetchPublicBrandingFirestore();
        if (!active) return;

        if (isCloudMode && authUser.role === 'admin') {
          let effectiveLogoUrl = sanitizeAppLogoUrl(currentSchool.appLogoUrl);

          // Upgrade legacy /api/brand/logo or empty cloud logo using existing server logo file
          if (!effectiveLogoUrl || effectiveLogoUrl.startsWith('/api/brand/logo')) {
            const probeUrl = effectiveLogoUrl || '/api/brand/logo';
            const converted = await readExistingServerLogoAsDataUrl(probeUrl);
            if (!active) return;
            if (converted) {
              effectiveLogoUrl = converted;
              await handleSaveSchoolNow({
                ...currentSchool,
                appLogoUrl: converted,
              });
              return;
            }
          }

          // Otherwise ensure publicBranding/app matches settings/school
          const needsPublicSync =
            !cloudBrand ||
            cloudBrand.appName !== getAppName(currentSchool.appName) ||
            cloudBrand.appLogoUrl !== effectiveLogoUrl ||
            cloudBrand.appLogoPreset !== sanitizeAppLogoPreset(currentSchool.appLogoPreset) ||
            cloudBrand.appLogoColor !== sanitizeAppLogoColor(currentSchool.appLogoColor);

          if (needsPublicSync) {
            await syncPublicBrandingFirestore({
              ...currentSchool,
              appLogoUrl: effectiveLogoUrl,
            });
          }
          return;
        }

        // Personal & non-admin accounts: apply cloud publicBranding logo if local/school logo is missing or legacy
        if (cloudBrand) {
          const curLogo = sanitizeAppLogoUrl(currentSchool.appLogoUrl);
          const shouldAdoptCloudLogo =
            Boolean(cloudBrand.appLogoUrl) && (!curLogo || curLogo.startsWith('/api/brand/logo'));
          const nextBrandSchool: SchoolConfig = {
            ...currentSchool,
            appName: cloudBrand.appName || getAppName(currentSchool.appName),
            appLogoUrl: shouldAdoptCloudLogo ? cloudBrand.appLogoUrl : curLogo,
            appLogoPreset:
              cloudBrand.appLogoPreset || sanitizeAppLogoPreset(currentSchool.appLogoPreset),
            appLogoColor:
              cloudBrand.appLogoColor || sanitizeAppLogoColor(currentSchool.appLogoColor),
          };
          cacheAppBrand({
            appName: nextBrandSchool.appName,
            appLogoUrl: nextBrandSchool.appLogoUrl,
            appLogoPreset: nextBrandSchool.appLogoPreset,
            appLogoColor: nextBrandSchool.appLogoColor,
          });
          if (shouldAdoptCloudLogo) {
            setDatabase((prev) => ({ ...prev, school: nextBrandSchool }));
          }
        }
      } catch {
        // Non-fatal: keep existing logo cache
      }
    })();

    return () => {
      active = false;
    };
  }, [authUser, dataReady, isCloudMode]);

  async function handleRenameAppSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenameError('Nama aplikasi tidak boleh kosong.');
      return;
    }
    setRenameSaving(true);
    setRenameError(null);
    try {
      await handleSaveSchoolNow({
        ...databaseRef.current.school,
        appName: trimmed.slice(0, 60),
      });
      setRenameModalOpen(false);
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Gagal menyimpan nama aplikasi.');
    } finally {
      setRenameSaving(false);
    }
  }

  function handleUpdatePrintOptions(nextPrint: PrintOptions) {
    setDatabase((prev) => ({ ...prev, printOptions: nextPrint }));
    scheduleDebouncedTask('school_settings', async () => {
      if (isCloudMode) {
        const { saveSchoolConfigFirestore } = await loadFirestoreDb();
        const curr = databaseRef.current;
        const mergedSchool = {
          ...curr.school,
          classes: Array.from(
            new Set([
              curr.school.kelas,
              ...(curr.school.classes ?? []),
              ...(curr.classes ?? []).map((c) => c.name),
              ...curr.students.map((s) => s.kelas),
              ...(curr.waliKelasAccounts ?? []).map((w) => w.className),
              ...(curr.inputRaporEntries ?? []).map((e) => e.kelas),
            ].map((c) => (c || '').trim()).filter(Boolean))
          ).sort((a, b) => a.localeCompare(b)),
        };
        await saveSchoolConfigFirestore(mergedSchool, nextPrint, {
          students: curr.students,
          waliKelasAccounts: curr.waliKelasAccounts,
          existingClasses: curr.classes,
        });
      } else {
        await saveSchoolConfigApi(databaseRef.current.school, nextPrint);
      }
    });
  }

  function handleUpdateSubjects(nextSubjects: Subject[]) {
    pendingSubjectListRef.current = nextSubjects;
    setDatabase((prev) => ({ ...prev, subjects: nextSubjects }));
    scheduleDebouncedTask('subjects_list', async () => {
      await flushPendingSubjectsSave();
    });
  }

  async function handleSaveSubjectsNow(nextSubjects?: Subject[]) {
    if (nextSubjects) {
      pendingSubjectListRef.current = nextSubjects;
      setDatabase((prev) => ({ ...prev, subjects: nextSubjects }));
    } else if (!pendingSubjectListRef.current) {
      pendingSubjectListRef.current = databaseRef.current.subjects;
    }
    await flushPendingSubjectsSave();
  }

  async function handleSaveSubjectAccount(
    subjectId: string,
    payload: {
      teacherUsername: string;
      teacherEmail?: string;
      teacherName: string;
      teacherNip: string;
      newPassword?: string;
    }
  ) {
    if (isCloudMode) {
      const [
        { saveSubjectAccountFirestore },
        { hashPasswordClient, isValidCredentialUsername },
      ] = await Promise.all([loadFirestoreDb(), loadPasswordHash()]);

      const cleanUsername = payload.teacherUsername.trim().toLowerCase();
      if (!isValidCredentialUsername(cleanUsername)) {
        throw new Error(
          'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).'
        );
      }
      if (payload.newPassword && payload.newPassword.length < 6) {
        throw new Error('Password baru minimal 6 karakter.');
      }

      const passwordHash = payload.newPassword
        ? await hashPasswordClient(payload.newPassword)
        : undefined;

      await saveSubjectAccountFirestore(
        subjectId,
        {
          ...payload,
          teacherUsername: cleanUsername,
          passwordHash,
          hasPassword: passwordHash ? true : undefined,
        },
        databaseRef.current
      );

      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasToken) {
        await saveTeacherAccountApi(subjectId, {
          ...payload,
          teacherUsername: cleanUsername,
        }).catch(() => null);
      }
      return;
    }
    const res = await saveTeacherAccountApi(subjectId, payload);
    setDatabase((prev) => ({ ...prev, subjects: res.subjects }));
  }

  async function handleSaveAllSubjectAccounts(
    items: Array<{
      subjectId: string;
      teacherUsername: string;
      teacherEmail?: string;
      teacherName: string;
      teacherNip: string;
      newPassword?: string;
    }>
  ) {
    if (items.length === 0) return;

    if (isCloudMode) {
      const [
        { saveAllSubjectAccountsFirestore },
        { hashPasswordClient, isValidCredentialUsername },
      ] = await Promise.all([loadFirestoreDb(), loadPasswordHash()]);

      const prepared = await Promise.all(
        items.map(async (item) => {
          const cleanUsername = item.teacherUsername.trim().toLowerCase();
          if (!isValidCredentialUsername(cleanUsername)) {
            throw new Error(
              `Username untuk mapel ${item.subjectId} minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).`
            );
          }
          if (item.newPassword && item.newPassword.length < 6) {
            throw new Error(`Password baru untuk mapel ${item.subjectId} minimal 6 karakter.`);
          }
          const passwordHash = item.newPassword
            ? await hashPasswordClient(item.newPassword)
            : undefined;
          return {
            subjectId: item.subjectId,
            teacherUsername: cleanUsername,
            teacherEmail: item.teacherEmail?.trim().toLowerCase() ?? '',
            teacherName: item.teacherName.trim(),
            teacherNip: item.teacherNip.trim(),
            passwordHash,
          };
        })
      );

      await saveAllSubjectAccountsFirestore(prepared, databaseRef.current);
      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasToken) {
        for (const item of items) {
          await saveTeacherAccountApi(item.subjectId, {
            ...item,
            teacherUsername: item.teacherUsername.trim().toLowerCase(),
          }).catch(() => null);
        }
      }
      return;
    }

    let latestSubjects = databaseRef.current.subjects;
    for (const item of items) {
      const res = await saveTeacherAccountApi(item.subjectId, item);
      latestSubjects = res.subjects;
    }
    setDatabase((prev) => ({ ...prev, subjects: latestSubjects }));
  }

  async function handleBulkProvision(payload: {
    mode: 'random' | 'uniform';
    password?: string;
    overwriteExisting: boolean;
  }): Promise<ProvisionedCredential[]> {
    if (isCloudMode) {
      if (payload.mode === 'uniform' && (payload.password ?? '').length < 6) {
        throw new Error('Password seragam minimal 6 karakter.');
      }

      const [
        { syncBulkTeacherAccountsFirestore },
        { generateReadablePasswordClient, hashPasswordClient, isValidCredentialUsername },
      ] = await Promise.all([loadFirestoreDb(), loadPasswordHash()]);

      const dbSnap = databaseRef.current;
      const waliUsernames = new Set(
        (dbSnap.waliKelasAccounts ?? []).map((w) => w.username.trim().toLowerCase()).filter(Boolean)
      );

      const nextSubjects: Subject[] = [];
      const credentials: ProvisionedCredential[] = [];
      const credentialHashesByUsername: Record<string, string> = {};
      const generatedByUsername = new Map<string, { plain: string; hash: string }>();

      for (const subj of dbSnap.subjects) {
        const fallbackSlug = subj.id.toLowerCase().replace(/[^a-z0-9]/g, '') || 'mapel';
        let uname = (subj.teacherUsername || `guru_${fallbackSlug}`).trim().toLowerCase();
        if (!isValidCredentialUsername(uname) || uname === 'admin' || waliUsernames.has(uname)) {
          uname = `mapel_${fallbackSlug}`;
        }

        const alreadyHasPassword = Boolean(subj.hasPassword);
        if (!payload.overwriteExisting && alreadyHasPassword) {
          nextSubjects.push({
            ...subj,
            teacherUsername: uname,
            hasPassword: true,
          });
          continue;
        }

        let pair = generatedByUsername.get(uname);
        if (!pair) {
          const plain =
            payload.mode === 'uniform'
              ? (payload.password as string)
              : generateReadablePasswordClient(8);
          const hash = await hashPasswordClient(plain);
          pair = { plain, hash };
          generatedByUsername.set(uname, pair);
        }

        credentialHashesByUsername[uname] = pair.hash;
        nextSubjects.push({
          ...subj,
          teacherUsername: uname,
          hasPassword: true,
        });
        credentials.push({
          subjectId: subj.id,
          subjectName: subj.name,
          teacherName: subj.teacherName,
          username: uname,
          password: pair.plain,
        });
      }

      await syncBulkTeacherAccountsFirestore(nextSubjects, dbSnap, credentialHashesByUsername);

      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasToken) {
        await bulkProvisionTeacherAccountsApi({
          ...payload,
          subjects: nextSubjects.map((s) => ({
            id: s.id,
            name: s.name,
            group: s.group,
            order: s.order,
            teacherUsername: s.teacherUsername,
            teacherName: s.teacherName,
            teacherNip: s.teacherNip,
            teacherEmail: s.teacherEmail ?? '',
          })),
        }).catch(() => null);
      }

      return credentials;
    }

    const res = await bulkProvisionTeacherAccountsApi(payload);
    setDatabase((prev) => ({ ...prev, subjects: res.subjects }));
    return res.credentials;
  }

  async function ensureServerAdminToken(forceRefresh = false): Promise<boolean> {
    if (!forceRefresh && getAuthToken()) return true;
    const { auth } = await loadFirebaseAuth();
    const fbUser = auth.currentUser;
    if (!fbUser) return false;
    try {
      const idToken = await fbUser.getIdToken(forceRefresh);
      try {
        await loginWithGoogleToken(idToken);
      } catch {
        // Fallback: server requireAuth also verifies Firebase ID token directly
        setAuthToken(idToken);
      }
      return Boolean(getAuthToken());
    } catch {
      return false;
    }
  }

  async function runWithAdminServerAuth<T>(fn: () => Promise<T>): Promise<T> {
    const ok = await ensureServerAdminToken(false);
    if (!ok) {
      throw new Error(
        'Sesi login Google belum tersedia. Silakan keluar lalu masuk kembali dengan Google.'
      );
    }
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('Sesi login') || msg.includes('401')) {
        const refreshed = await ensureServerAdminToken(true);
        if (refreshed) {
          return await fn();
        }
      }
      throw err;
    }
  }

  async function handleSaveWaliAccount(
    className: string,
    payload: {
      tahunPelajaran?: string;
      username: string;
      waliEmail?: string;
      fullName: string;
      nip: string;
      newPassword?: string;
    }
  ) {
    const targetTahun = normalizeTahunPelajaran(payload.tahunPelajaran || activeTahunPelajaran);
    if (isCloudMode) {
      const [{ saveWaliAccountFirestore }, { hashPasswordClient, isValidCredentialUsername }] =
        await Promise.all([loadFirestoreDb(), loadPasswordHash()]);

      const cleanUsername = payload.username.trim().toLowerCase();
      if (!isValidCredentialUsername(cleanUsername)) {
        throw new Error(
          'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).'
        );
      }
      if (payload.newPassword && payload.newPassword.length < 6) {
        throw new Error('Password baru minimal 6 karakter.');
      }

      const passwordHash = payload.newPassword
        ? await hashPasswordClient(payload.newPassword)
        : undefined;

      await saveWaliAccountFirestore(
        className,
        {
          ...payload,
          tahunPelajaran: targetTahun,
          username: cleanUsername,
          passwordHash,
          hasPassword: passwordHash ? true : undefined,
        },
        databaseRef.current
      );

      // Best-effort sync with local Express store when available
      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasToken) {
        await saveWaliKelasAccountApi(className, {
          ...payload,
          tahunPelajaran: targetTahun,
          username: cleanUsername,
        }).catch(() => null);
      }
      return;
    }
    const res = await saveWaliKelasAccountApi(className, {
      ...payload,
      tahunPelajaran: targetTahun,
    });
    setDatabase((prev) => ({
      ...prev,
      waliKelasAccounts: res.waliKelasAccounts,
      school: res.school ?? prev.school,
    }));
  }

  async function handleBulkProvisionWali(payload: {
    mode: 'random' | 'uniform';
    password?: string;
    overwriteExisting: boolean;
    tahunPelajaran?: string;
  }): Promise<ProvisionedWaliCredential[]> {
    const targetTahun = normalizeTahunPelajaran(payload.tahunPelajaran || activeTahunPelajaran);
    if (isCloudMode) {
      if (payload.mode === 'uniform' && (payload.password ?? '').length < 6) {
        throw new Error('Password seragam minimal 6 karakter.');
      }

      const [
        { makeWaliAccountDocId, syncBulkWaliAccountsFirestore },
        { generateReadablePasswordClient, hashPasswordClient, isValidCredentialUsername },
      ] = await Promise.all([loadFirestoreDb(), loadPasswordHash()]);

      const dbSnap = databaseRef.current;
      const allExisting = dbSnap.waliKelasAccounts ?? [];
      const subjectUsernames = new Set(
        dbSnap.subjects.map((s) => s.teacherUsername.trim().toLowerCase()).filter(Boolean)
      );

      const knownClasses = Array.from(
        new Set(
          [
            dbSnap.school.kelas,
            ...(dbSnap.school.classes ?? []),
            ...dbSnap.students.map((st) => st.kelas),
            ...allExisting.map((w) => w.className),
          ]
            .map((c) => (c || '').trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b));

      const nextAccounts: WaliKelasAccount[] = [];
      const credentials: ProvisionedWaliCredential[] = [];
      const credentialHashesByUsername: Record<string, string> = {};
      const generatedByUsername = new Map<string, { plain: string; hash: string }>();

      for (const cls of knownClasses) {
        const existingExact = allExisting.find(
          (w) =>
            w.className.trim().toLowerCase() === cls.toLowerCase() &&
            normalizeTahunPelajaran(w.tahunPelajaran) === targetTahun
        );
        const existingLegacy = allExisting.find(
          (w) =>
            w.className.trim().toLowerCase() === cls.toLowerCase() &&
            !normalizeTahunPelajaran(w.tahunPelajaran)
        );
        const existing = existingExact ?? existingLegacy;
        const slug = cls.toLowerCase().replace(/[^a-z0-9]/g, '') || 'kelas';
        const isDefaultClass = cls.toLowerCase() === (dbSnap.school.kelas || '').trim().toLowerCase();

        let uname = (existing?.username ?? `wali_${slug}`).trim().toLowerCase();
        if (!isValidCredentialUsername(uname) || uname === 'admin' || subjectUsernames.has(uname)) {
          uname = `walikelas_${slug}`;
        }

        const fullName =
          existing?.fullName?.trim() ||
          (isDefaultClass ? dbSnap.school.waliKelasNama : `Wali Kelas ${cls}`);
        const nip = existing?.nip ?? (isDefaultClass ? dbSnap.school.waliKelasNip : '');
        const waliEmail = existing?.waliEmail ?? '';
        const id = existingExact?.id || makeWaliAccountDocId(cls, targetTahun);

        const alreadyHasPassword = Boolean(existingExact?.hasPassword);
        if (!payload.overwriteExisting && alreadyHasPassword) {
          nextAccounts.push({
            id,
            className: cls,
            tahunPelajaran: targetTahun,
            username: uname,
            waliEmail,
            fullName,
            nip,
            hasPassword: true,
          });
          continue;
        }

        let pair = generatedByUsername.get(uname);
        if (!pair) {
          const plain =
            payload.mode === 'uniform'
              ? (payload.password as string)
              : generateReadablePasswordClient(8);
          const hash = await hashPasswordClient(plain);
          pair = { plain, hash };
          generatedByUsername.set(uname, pair);
        }

        credentialHashesByUsername[uname] = pair.hash;
        nextAccounts.push({
          id,
          className: cls,
          tahunPelajaran: targetTahun,
          username: uname,
          waliEmail,
          fullName,
          nip,
          hasPassword: true,
        });
        credentials.push({
          className: cls,
          fullName,
          username: uname,
          password: pair.plain,
        });
      }

      await syncBulkWaliAccountsFirestore(nextAccounts, dbSnap, credentialHashesByUsername);

      // Best-effort sync to local Express store if active
      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasToken) {
        await bulkProvisionWaliKelasAccountsApi({
          ...payload,
          tahunPelajaran: targetTahun,
          accounts: nextAccounts.map((acc) => ({
            className: acc.className,
            tahunPelajaran: targetTahun,
            username: acc.username,
            fullName: acc.fullName,
            nip: acc.nip,
            waliEmail: acc.waliEmail,
          })),
        }).catch(() => null);
      }

      return credentials;
    }
    const res = await bulkProvisionWaliKelasAccountsApi({
      ...payload,
      tahunPelajaran: targetTahun,
    });
    setDatabase((prev) => ({ ...prev, waliKelasAccounts: res.waliKelasAccounts }));
    return res.credentials;
  }

  async function handleSaveAllWaliAccounts(
    items: Array<{
      className: string;
      tahunPelajaran?: string;
      username: string;
      waliEmail?: string;
      fullName: string;
      nip: string;
      newPassword?: string;
    }>
  ) {
    if (items.length === 0) return;

    if (isCloudMode) {
      const [{ saveAllWaliAccountsFirestore }, { hashPasswordClient, isValidCredentialUsername }] =
        await Promise.all([loadFirestoreDb(), loadPasswordHash()]);

      const prepared = await Promise.all(
        items.map(async (item) => {
          const cleanUsername = item.username.trim().toLowerCase();
          if (!isValidCredentialUsername(cleanUsername)) {
            throw new Error(
              `Username kelas ${item.className} minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).`
            );
          }
          if (item.newPassword && item.newPassword.length < 6) {
            throw new Error(`Password baru kelas ${item.className} minimal 6 karakter.`);
          }
          const passwordHash = item.newPassword
            ? await hashPasswordClient(item.newPassword)
            : undefined;
          return {
            className: item.className,
            tahunPelajaran: normalizeTahunPelajaran(item.tahunPelajaran || activeTahunPelajaran),
            username: cleanUsername,
            waliEmail: item.waliEmail?.trim().toLowerCase() ?? '',
            fullName: item.fullName.trim(),
            nip: item.nip.trim(),
            passwordHash,
          };
        })
      );

      await saveAllWaliAccountsFirestore(prepared, databaseRef.current);

      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasToken) {
        for (const item of items) {
          await saveWaliKelasAccountApi(item.className, {
            ...item,
            tahunPelajaran: normalizeTahunPelajaran(item.tahunPelajaran || activeTahunPelajaran),
            username: item.username.trim().toLowerCase(),
          }).catch(() => null);
        }
      }
      return;
    }

    let latestAccounts: WaliKelasAccount[] | undefined;
    let latestSchool: SchoolConfig | undefined;
    for (const item of items) {
      const res = await saveWaliKelasAccountApi(item.className, {
        ...item,
        tahunPelajaran: normalizeTahunPelajaran(item.tahunPelajaran || activeTahunPelajaran),
      });
      latestAccounts = res.waliKelasAccounts;
      if (res.school) latestSchool = res.school;
    }
    if (latestAccounts) {
      setDatabase((prev) => ({
        ...prev,
        waliKelasAccounts: latestAccounts,
        school: latestSchool ?? prev.school,
      }));
    }
  }

  async function handleSaveWaliStudentNotes(
    studentId: string,
    payload: {
      attendance: { sakit: number; izin: number; tanpaKeterangan: number };
      catatan: string;
    }
  ) {
    if (isCloudMode) {
      const { updateWaliStudentNotesFirestore } = await loadFirestoreDb();
      await updateWaliStudentNotesFirestore(studentId, payload);
      return;
    }
    const res = await updateWaliKelasStudentNotesApi(studentId, payload);
    setDatabase((prev) => ({
      ...prev,
      students: prev.students.map((st) => (st.id === studentId ? res.student : st)),
    }));
  }

  async function handleSaveInputRaporAccount(payload: {
    id?: string;
    username: string;
    email?: string;
    fullName: string;
    note?: string;
    accountStatus?: PersonalAccountStatus;
    waliClassName?: string;
    active: boolean;
    newPassword?: string;
  }): Promise<InputRaporAccount> {
    if (isCloudMode) {
      const [
        { saveInputRaporAccountFirestore },
        { hashPasswordClient, isValidCredentialUsername },
      ] = await Promise.all([loadFirestoreDb(), loadPasswordHash()]);

      const cleanUsername = payload.username.trim().toLowerCase();
      if (!isValidCredentialUsername(cleanUsername)) {
        throw new Error(
          'Username minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).'
        );
      }
      if (payload.newPassword && payload.newPassword.length < 6) {
        throw new Error('Password baru minimal 6 karakter.');
      }

      const passwordHash = payload.newPassword
        ? await hashPasswordClient(payload.newPassword)
        : undefined;

      const saved = await saveInputRaporAccountFirestore(
        {
          ...payload,
          username: cleanUsername,
          passwordHash,
        },
        databaseRef.current
      );

      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasToken) {
        await updateInputRaporAccountApi(saved.id, {
          ...payload,
          id: saved.id,
          username: cleanUsername,
          cloudMirror: true,
        }).catch(() => null);
      }
      return saved;
    }

    const res = payload.id
      ? await updateInputRaporAccountApi(payload.id, payload)
      : await createInputRaporAccountApi(payload);
    setDatabase((prev) => ({
      ...prev,
      inputRaporAccounts: res.inputRaporAccounts,
    }));
    return res.account;
  }

  async function handleDeleteInputRaporAccount(account: InputRaporAccount) {
    if (isCloudMode) {
      const { deleteInputRaporAccountFirestore } = await loadFirestoreDb();
      await deleteInputRaporAccountFirestore(account);
      const hasToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasToken) {
        await deleteInputRaporAccountApi(account.id).catch(() => null);
      }
      return;
    }
    const res = await deleteInputRaporAccountApi(account.id);
    setDatabase((prev) => ({
      ...prev,
      inputRaporAccounts: res.inputRaporAccounts,
    }));
  }

  function resolveCloudOperatorAccount() {
    if (!authUser?.username && !authUser?.accountId) return undefined;
    const accounts = databaseRef.current.inputRaporAccounts ?? [];
    const uname = (authUser.username || '').trim().toLowerCase();
    const uemail = (authUser.email || '').trim().toLowerCase();
    const matched = accounts.find(
      (a) =>
        (authUser.accountId && a.id === authUser.accountId) ||
        (uname && a.username.trim().toLowerCase() === uname) ||
        (uemail && (a.email || '').trim().toLowerCase() === uemail)
    );
    if (matched) {
      return {
        id: matched.id,
        username: matched.username,
        fullName: matched.fullName || authUser.displayName || matched.username,
      };
    }
    const fallbackId =
      authUser.accountId ||
      (uname ? `irap_${uname.replace(/[^a-z0-9_-]/g, '_')}` : '');
    if (!fallbackId) return undefined;
    return {
      id: fallbackId,
      username: uname || 'operator',
      fullName: authUser.displayName || uname || 'Operator',
    };
  }

  async function handleOperatorCreateStudentReport(
    studentData: Omit<Student, 'id'>
  ): Promise<Student> {
    const taggedData: Omit<Student, 'id'> = {
      ...studentData,
      semester: studentData.semester?.trim() || activeSemester,
      tahunPelajaran: studentData.tahunPelajaran?.trim() || activeTahunPelajaran,
    };
    if (isCloudMode) {
      const { addStudentFirestore } = await loadFirestoreDb();
      const operatorAccount = resolveCloudOperatorAccount();
      const baseDb = databaseRef.current;
      const raporSubjects = resolveRaporAkhirSubjects(baseDb.subjects);
      const seenIds = new Set(baseDb.subjects.map((s) => s.id));
      const mergedDb: SasDatabase = {
        ...baseDb,
        subjects: [...baseDb.subjects, ...raporSubjects.filter((s) => !seenIds.has(s.id))],
      };
      return addStudentFirestore(taggedData, mergedDb, {
        isLimitedOperator: true,
        operatorAccount,
        source: 'manual',
      });
    }
    const res = await createInputRaporStudentApi(taggedData);
    setDatabase((prev) => ({
      ...prev,
      students: [...prev.students, res.student],
    }));
    if (res.sheetSynced) {
      setOperatorSheetFeedback({
        type: 'success',
        text: `Data "${res.student.name}" berhasil tersimpan ke database & Google Sheets.`,
        nonce: Date.now(),
      });
    } else if (res.sheetError) {
      setOperatorSheetFeedback({
        type: 'error',
        text: `Data "${res.student.name}" tersimpan di server, tetapi Google Sheets belum terbarui: ${res.sheetError}`,
        nonce: Date.now(),
      });
    }
    return res.student;
  }

  async function handleOperatorSaveStudentNow(updated: Student): Promise<void> {
    if (isCloudMode) {
      const { updateStudentFirestore } = await loadFirestoreDb();
      const operatorAccount = resolveCloudOperatorAccount();
      const baseDb = databaseRef.current;
      const raporSubjects = resolveRaporAkhirSubjects(baseDb.subjects);
      const seenIds = new Set(baseDb.subjects.map((s) => s.id));
      const mergedDb: SasDatabase = {
        ...baseDb,
        subjects: [...baseDb.subjects, ...raporSubjects.filter((s) => !seenIds.has(s.id))],
      };
      await updateStudentFirestore(updated, mergedDb, {
        isLimitedOperator: true,
        operatorAccount,
        source: 'manual',
      });
      return;
    }
    const res = await updateInputRaporStudentApi(updated);
    setDatabase((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === updated.id ? res.student : s)),
    }));
    if (res.sheetSynced) {
      setOperatorSheetFeedback({
        type: 'success',
        text: `Perubahan "${res.student.name}" berhasil tersimpan ke database & Google Sheets.`,
        nonce: Date.now(),
      });
    } else if (res.sheetError) {
      setOperatorSheetFeedback({
        type: 'error',
        text: `Perubahan "${res.student.name}" tersimpan di server, tetapi Google Sheets belum terbarui: ${res.sheetError}`,
        nonce: Date.now(),
      });
    }
  }

  async function handleSaveTeacherScore(studentId: string, subjectId: string, scores: number[]) {
    if (isCloudMode) {
      const { saveStudentSubjectScoreFirestore } = await loadFirestoreDb();
      await saveStudentSubjectScoreFirestore(studentId, subjectId, scores, databaseRef.current);
      return;
    }
    const res = await saveTeacherSubjectScoreApi(studentId, subjectId, scores);
    setDatabase((prev) => ({
      ...prev,
      students: prev.students.map((st) =>
        st.id === studentId
          ? { ...st, scores: { ...st.scores, [subjectId]: res.scores } }
          : st
      ),
    }));
  }

  async function handleBatchSaveTeacherScores(
    subjectId: string,
    updates: Array<{ studentId: string; scores: number[] }>
  ) {
    if (isCloudMode) {
      const { batchSaveTeacherScoresFirestore } = await loadFirestoreDb();
      await batchSaveTeacherScoresFirestore(subjectId, updates, databaseRef.current);
      return;
    }
    await batchSaveTeacherSubjectScoresApi(subjectId, updates);
    const updateMap = new Map(updates.map((u) => [u.studentId, u.scores]));
    setDatabase((prev) => ({
      ...prev,
      students: prev.students.map((st) => {
        const nextArr = updateMap.get(st.id);
        if (!nextArr) return st;
        return { ...st, scores: { ...st.scores, [subjectId]: nextArr } };
      }),
    }));
  }

  async function handleImportStudents(payload: {
    students: ImportStudentPayloadItem[];
    duplicateMode: 'skip' | 'update' | 'add';
    applySchoolFromFirst: boolean;
  }) {
    const taggedPayload = {
      ...payload,
      students: payload.students.map((item) => ({
        ...item,
        semester: item.semester?.trim() || activeSemester,
        tahunPelajaran: item.tahunPelajaran?.trim() || activeTahunPelajaran,
      })),
    };
    if (isCloudMode) {
      const { importStudentsFirestore } = await loadFirestoreDb();
      const res = await importStudentsFirestore(taggedPayload, databaseRef.current);
      if (!selectedStudentId && res.students[0]?.id) {
        setSelectedStudentId(res.students[0].id);
      }
      return {
        importedCount: res.importedCount,
        updatedCount: res.updatedCount,
        skippedCount: res.skippedCount,
      };
    }
    const res = await importStudentsApi(taggedPayload);
    setDatabase((prev) => ({
      ...prev,
      students: res.students,
      school: res.school,
    }));
    if (!selectedStudentId && res.students[0]?.id) {
      setSelectedStudentId(res.students[0].id);
    }
    return {
      importedCount: res.importedCount,
      updatedCount: res.updatedCount,
      skippedCount: res.skippedCount,
    };
  }

  function handleCreateClass(className: string) {
    const cleaned = className.trim().toUpperCase();
    if (!cleaned) return;
    const nextClasses = Array.from(new Set([...availableClasses, cleaned])).sort((a, b) =>
      a.localeCompare(b)
    );
    handleUpdateSchool({
      ...database.school,
      classes: nextClasses,
    });
  }

  async function handleResetDefault() {
    if (isCloudMode) {
      const { resetOrRestoreFirestore } = await loadFirestoreDb();
      await resetOrRestoreFirestore(DEFAULT_DATABASE, databaseRef.current);
      setSelectedStudentId(DEFAULT_DATABASE.students[0]?.id ?? '');
      return;
    }
    const res = await resetDatabaseApi();
    setDatabase(res);
    setSelectedStudentId(res.students[0]?.id ?? '');
  }

  async function handleRestoreDatabase(restored: SasDatabase) {
    if (isCloudMode) {
      const { resetOrRestoreFirestore } = await loadFirestoreDb();
      await resetOrRestoreFirestore(restored, databaseRef.current);
      setSelectedStudentId(restored.students[0]?.id ?? '');
      return;
    }
    const res = await restoreDatabaseApi(restored);
    setDatabase(res);
    setSelectedStudentId(res.students[0]?.id ?? '');
  }

  async function handleSyncAllDatabases(): Promise<string> {
    if (isCloudMode) {
      const refreshedToken = await ensureServerAdminToken(true).catch(() => false);
      const hasServerToken =
        refreshedToken || (await ensureServerAdminToken(false).catch(() => false));
      // Wait for any background flush, then explicitly drain pending personal account queue
      await flushPendingNowRef.current?.();
      let pendingPersonalPulled = 0;
      let serverSnapshot: SasDatabase | null = null;
      if (hasServerToken) {
        const pendingRes = await fetchPendingInputRaporStudentsApi().catch(() => null);
        const pendingItems = pendingRes?.pending ?? [];
        if (pendingItems.length > 0) {
          const currentDb = databaseRef.current;
          const processedAck: Array<{ studentId: string; updatedAt: string }> = [];
          const { updateStudentFirestore } = await loadFirestoreDb();
          const raporSubjects = resolveRaporAkhirSubjects(currentDb.subjects);
          const seenSubIds = new Set(currentDb.subjects.map((s) => s.id));
          const mergedDbForSync: SasDatabase = {
            ...currentDb,
            subjects: [
              ...currentDb.subjects,
              ...raporSubjects.filter((s) => !seenSubIds.has(s.id)),
            ],
          };
          for (const item of pendingItems) {
            try {
              const matchedAcc = (currentDb.inputRaporAccounts ?? []).find(
                (acc) =>
                  (item.accountId && acc.id === item.accountId) ||
                  (item.username && acc.username.toLowerCase() === item.username.toLowerCase()) ||
                  (item.student.lastInputByAccountId && acc.id === item.student.lastInputByAccountId)
              );
              const operatorAccount = matchedAcc
                ? {
                    id: matchedAcc.id,
                    username: matchedAcc.username,
                    fullName: matchedAcc.fullName || item.displayName || matchedAcc.username,
                  }
                : item.accountId && item.username
                  ? {
                      id: item.accountId,
                      username: item.username,
                      fullName: item.displayName || item.username,
                    }
                  : undefined;
              await updateStudentFirestore(
                item.student,
                mergedDbForSync,
                operatorAccount ? { operatorAccount, source: 'sync' } : undefined
              );
              processedAck.push({
                studentId: item.student.id,
                updatedAt: item.updatedAt,
              });
              pendingPersonalPulled += 1;
            } catch (err) {
              console.warn(`Gagal menarik siswa antrean personal (${item.student.id}):`, err);
            }
          }
          if (processedAck.length > 0) {
            await ackPendingInputRaporStudentsApi(processedAck).catch(() => null);
          }
        }
        serverSnapshot = await fetchAdminBootstrap().catch(async () => {
          const retried = await ensureServerAdminToken(true).catch(() => false);
          return retried ? fetchAdminBootstrap().catch(() => null) : null;
        });
      }
      // Merge Express server snapshot + Google Sheets Apps Script snapshot + same-browser local backups
      // so EVERY personal account record across all sources is pulled and saved permanently.
      const combinedSchoolClasses = new Set<string>(databaseRef.current.school.classes ?? []);
      const combinedAccountsMap = new Map<string, InputRaporAccount>();
      const combinedStudentsMap = new Map<string, Student>();
      const combinedEntriesMap = new Map<string, InputRaporEntry>();
      const addSnapshotSource = (snap: Partial<SasDatabase> | null | undefined) => {
        if (!snap) return;
        for (const c of snap.school?.classes ?? []) {
          if (c?.trim()) combinedSchoolClasses.add(c.trim());
        }
        for (const acc of snap.inputRaporAccounts ?? []) {
          if (!acc?.id) continue;
          if (!combinedAccountsMap.has(acc.id)) combinedAccountsMap.set(acc.id, acc);
        }
        for (const st of snap.students ?? []) {
          if (!st?.id) continue;
          const prev = combinedStudentsMap.get(st.id);
          if (!prev) {
            combinedStudentsMap.set(st.id, st);
          } else {
            const nextFinal = { ...(prev.finalScores ?? {}), ...(st.finalScores ?? {}) };
            const nextNotes = { ...(prev.competencyNotes ?? {}), ...(st.competencyNotes ?? {}) };
            const nextScores = { ...(prev.scores ?? {}), ...(st.scores ?? {}) };
            combinedStudentsMap.set(st.id, {
              ...prev,
              ...st,
              scores: nextScores,
              ...(Object.keys(nextFinal).length > 0 ? { finalScores: nextFinal } : {}),
              ...(Object.keys(nextNotes).length > 0 ? { competencyNotes: nextNotes } : {}),
              lastInputByAccountId: st.lastInputByAccountId || prev.lastInputByAccountId,
              lastInputByUsername: st.lastInputByUsername || prev.lastInputByUsername,
            });
          }
        }
        for (const entry of snap.inputRaporEntries ?? []) {
          if (!entry?.studentId) continue;
          const key = `${entry.accountId || entry.accountUsername || 'op'}__${entry.studentId}`;
          const prev = combinedEntriesMap.get(key);
          if (!prev || (entry.updatedAt ?? '') >= (prev.updatedAt ?? '')) {
            combinedEntriesMap.set(key, entry);
          }
        }
      };

      addSnapshotSource(serverSnapshot);

      const localBackups = loadAllPersonalLocalBackups();
      if (localBackups.students.length > 0 || localBackups.inputRaporEntries.length > 0) {
        addSnapshotSource({
          school: { ...databaseRef.current.school, classes: localBackups.schoolClasses },
          inputRaporAccounts: localBackups.inputRaporAccounts,
          students: localBackups.students,
          inputRaporEntries: localBackups.inputRaporEntries,
        });
      }

      if (appsScriptConfig?.webAppUrl) {
        try {
          const remote = await loadDatabaseFromAppsScript(appsScriptConfig, databaseRef.current);
          addSnapshotSource({
            school: remote.database.school,
            inputRaporAccounts: remote.database.inputRaporAccounts,
            students: remote.database.students,
            inputRaporEntries: remote.database.inputRaporEntries,
          });
        } catch (err) {
          console.warn('Gagal menarik cadangan akun personal dari Google Sheets Apps Script:', err);
        }
      }

      const combinedSnapshot: Partial<SasDatabase> | undefined =
        combinedStudentsMap.size > 0 ||
        combinedEntriesMap.size > 0 ||
        combinedAccountsMap.size > 0
          ? {
              school: {
                ...databaseRef.current.school,
                classes: Array.from(combinedSchoolClasses).sort((a, b) => a.localeCompare(b)),
              },
              subjects: serverSnapshot?.subjects,
              waliKelasAccounts: serverSnapshot?.waliKelasAccounts,
              inputRaporAccounts: Array.from(combinedAccountsMap.values()),
              students: Array.from(combinedStudentsMap.values()),
              inputRaporEntries: Array.from(combinedEntriesMap.values()),
            }
          : serverSnapshot ?? undefined;

      const { syncAndBackfillOneToManyFirestore } = await loadFirestoreDb();
      const summary = await syncAndBackfillOneToManyFirestore(
        databaseRef.current,
        combinedSnapshot
      );
      const nextDb = summary.mergedDb ?? databaseRef.current;
      if (summary.mergedDb) {
        setDatabase(summary.mergedDb);
      }
      if (serverSnapshot) {
        lastPulledServerPersonalSigRef.current = JSON.stringify(
          (serverSnapshot.inputRaporEntries ?? []).map((e) => [
            e.accountId,
            e.studentId,
            e.updatedAt ?? '',
            e.filledSubjectsCount,
          ])
        );
      }
      if (hasServerToken) {
        await restoreDatabaseApi(nextDb).catch(() => null);
      }
      let sheetNote = '';
      if (appsScriptConfig?.webAppUrl && !appsScriptSyncInFlightRef.current) {
        appsScriptSyncInFlightRef.current = true;
        try {
          const res = await syncDatabaseToAppsScript(appsScriptConfig, nextDb, 'manual');
          lastAppsScriptSigRef.current = computeDatabaseSignature(nextDb);
          setAppsScriptConfig((prev) => {
            if (!prev) return null;
            const nextCfg: AppsScriptConfig = {
              ...prev,
              spreadsheetTitle: res.spreadsheetTitle || prev.spreadsheetTitle,
              spreadsheetUrl: res.spreadsheetUrl || prev.spreadsheetUrl,
              lastSyncedAt: res.syncedAt || new Date().toISOString(),
              lastSyncSummary: `${res.counts.students} siswa · ${res.counts.subjects} mapel · ${res.counts.sumatifEntries + res.counts.finalEntries} entri nilai`,
              lastSyncError: null,
            };
            saveAppsScriptConfig(nextCfg);
            return nextCfg;
          });
          sheetNote = ' Google Sheets juga diperbarui.';
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal update ke Google Sheets.';
          setAppsScriptConfig((prev) => {
            if (!prev) return null;
            const nextCfg: AppsScriptConfig = { ...prev, lastSyncError: msg };
            saveAppsScriptConfig(nextCfg);
            return nextCfg;
          });
          sheetNote = ` Catatan Google Sheets: ${msg}`;
        } finally {
          appsScriptSyncInFlightRef.current = false;
        }
      }
      const entryCount = (nextDb.inputRaporEntries ?? []).length;
      const accountCount = (nextDb.inputRaporAccounts ?? []).length;
      const activeAccountNames = new Set(
        (nextDb.inputRaporEntries ?? [])
          .map((e) => (e.accountUsername || e.accountId || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const emptyAccounts = (nextDb.inputRaporAccounts ?? []).filter(
        (a) =>
          !activeAccountNames.has(a.username.trim().toLowerCase()) &&
          !activeAccountNames.has(a.id.trim().toLowerCase())
      );
      const totalPulled = pendingPersonalPulled + summary.personalPulled;
      const total =
        totalPulled +
        summary.subjectsSynced +
        summary.classesSynced +
        summary.waliLinksSynced +
        summary.accountsSynced +
        summary.studentsSynced +
        summary.scoresSynced +
        summary.entriesSynced +
        summary.studentSubjectLinksSynced +
        summary.classSubjectLinksSynced +
        summary.accountStudentLinksSynced +
        summary.waliSubjectLinksSynced;
      if (total === 0) {
        const emptyHint =
          emptyAccounts.length > 0
            ? ` Belum ada data Cloud dari akun: ${emptyAccounts.map((a) => `@${a.username}`).join(', ')}. Minta pemilik akun klik tombol Sinkron di portalnya agar data terkirim ke database.`
            : '';
        return `Semua data akun personal, data induk, dan relasi sudah ditarik & tersinkron permanen (${entryCount} entri personal dari ${activeAccountNames.size}/${accountCount} akun, ${nextDb.students.length} siswa).${sheetNote}${emptyHint}`;
      }
      const parts: string[] = [];
      if (totalPulled > 0) parts.push(`${totalPulled} ditarik dari akun personal`);
      if (summary.subjectsSynced > 0) parts.push(`${summary.subjectsSynced} mapel`);
      if (summary.classesSynced > 0) parts.push(`${summary.classesSynced} kelas`);
      if (summary.waliLinksSynced > 0) parts.push(`${summary.waliLinksSynced} tautan wali`);
      if (summary.accountsSynced > 0) parts.push(`${summary.accountsSynced} akun`);
      if (summary.studentsSynced > 0) parts.push(`${summary.studentsSynced} siswa`);
      if (summary.scoresSynced > 0) parts.push(`${summary.scoresSynced} nilai`);
      if (summary.entriesSynced > 0) parts.push(`${summary.entriesSynced} entri rapor`);
      if (summary.studentSubjectLinksSynced > 0)
        parts.push(`${summary.studentSubjectLinksSynced} relasi siswa-mapel`);
      if (summary.classSubjectLinksSynced > 0)
        parts.push(`${summary.classSubjectLinksSynced} relasi kelas-mapel`);
      if (summary.accountStudentLinksSynced > 0)
        parts.push(`${summary.accountStudentLinksSynced} relasi akun-siswa`);
      if (summary.waliSubjectLinksSynced > 0)
        parts.push(`${summary.waliSubjectLinksSynced} relasi wali-mapel`);
      const emptyHint =
        emptyAccounts.length > 0
          ? ` Belum ada entri Cloud dari: ${emptyAccounts.map((a) => `@${a.username}`).join(', ')}.`
          : '';
      return `Sinkronisasi selesai (${parts.join(', ')}) — total ${entryCount} entri personal dari ${activeAccountNames.size}/${accountCount} akun, ${nextDb.students.length} siswa.${sheetNote}${emptyHint}`;
    }

    const latest = await fetchAdminBootstrap();
    setDatabase(latest);
    let sheetNote = '';
    if (appsScriptConfig?.webAppUrl && !appsScriptSyncInFlightRef.current) {
      appsScriptSyncInFlightRef.current = true;
      try {
        const res = await syncDatabaseToAppsScript(appsScriptConfig, latest, 'manual');
        lastAppsScriptSigRef.current = computeDatabaseSignature(latest);
        setAppsScriptConfig((prev) => {
          if (!prev) return null;
          const nextCfg: AppsScriptConfig = {
            ...prev,
            spreadsheetTitle: res.spreadsheetTitle || prev.spreadsheetTitle,
            spreadsheetUrl: res.spreadsheetUrl || prev.spreadsheetUrl,
            lastSyncedAt: res.syncedAt || new Date().toISOString(),
            lastSyncSummary: `${res.counts.students} siswa · ${res.counts.subjects} mapel · ${res.counts.sumatifEntries + res.counts.finalEntries} entri nilai`,
            lastSyncError: null,
          };
          saveAppsScriptConfig(nextCfg);
          return nextCfg;
        });
        sheetNote = ' Google Sheets juga diperbarui.';
      } catch (err) {
        sheetNote = ` Catatan Google Sheets: ${err instanceof Error ? err.message : 'Gagal update.'}`;
      } finally {
        appsScriptSyncInFlightRef.current = false;
      }
    }
    const stuSubLinks = latest.students.reduce(
      (acc, st) => acc + new Set([...(st.enrolledSubjectIds ?? []), ...Object.keys(st.scores ?? {}), ...Object.keys(st.finalScores ?? {})]).size,
      0
    );
    return `Data tersinkron permanen (${latest.students.length} siswa, ${(latest.inputRaporEntries ?? []).length} entri rapor akun personal, ${stuSubLinks} relasi siswa-mapel).${sheetNote}`;
  }

  async function handleImportPersonalSyncPacket(packet: PersonalSyncPacket): Promise<string> {
    const currentDb = databaseRef.current;
    const matchedAccount = buildAccountRecordFromPacket(
      packet,
      currentDb.inputRaporAccounts ?? []
    );
    const canonicalAccId = matchedAccount.id;
    const normalizedStudents = packet.students.map((st) => ({
      ...st,
      lastInputByAccountId: canonicalAccId,
      lastInputByUsername: matchedAccount.username,
    }));
    const normalizedEntries = packet.inputRaporEntries.map((entry) => ({
      ...entry,
      accountId: canonicalAccId,
      accountUsername: matchedAccount.username,
      accountName: matchedAccount.fullName || matchedAccount.username,
    }));

    const packetSnapshot: Partial<SasDatabase> = {
      school: {
        ...currentDb.school,
        classes: Array.from(
          new Set([...(currentDb.school.classes ?? []), ...packet.schoolClasses])
        ).sort((a, b) => a.localeCompare(b)),
      },
      inputRaporAccounts: [matchedAccount],
      students: normalizedStudents,
      inputRaporEntries: normalizedEntries,
    };

    if (isCloudMode) {
      const { syncAndBackfillOneToManyFirestore } = await loadFirestoreDb();
      const summary = await syncAndBackfillOneToManyFirestore(currentDb, packetSnapshot);
      const nextDb = summary.mergedDb ?? currentDb;
      if (summary.mergedDb) {
        setDatabase(summary.mergedDb);
      }
      const hasServerToken = await ensureServerAdminToken(false).catch(() => false);
      if (hasServerToken) {
        await restoreDatabaseApi(nextDb).catch(() => null);
      }
      return `Impor berhasil dari @${matchedAccount.username}: ${normalizedStudents.length} siswa & ${normalizedEntries.length} entri rapor sudah tersimpan permanen di Cloud.`;
    }

    // Server / local mode merge
    const stuMap = new Map<string, Student>(currentDb.students.map((s) => [s.id, s]));
    for (const st of normalizedStudents) {
      const prev = stuMap.get(st.id);
      if (!prev) {
        stuMap.set(st.id, st);
      } else {
        stuMap.set(st.id, {
          ...prev,
          ...st,
          scores: { ...(prev.scores ?? {}), ...(st.scores ?? {}) },
          finalScores: { ...(prev.finalScores ?? {}), ...(st.finalScores ?? {}) },
          competencyNotes: { ...(prev.competencyNotes ?? {}), ...(st.competencyNotes ?? {}) },
        });
      }
    }
    const accMap = new Map<string, InputRaporAccount>(
      (currentDb.inputRaporAccounts ?? []).map((a) => [a.id, a])
    );
    accMap.set(matchedAccount.id, matchedAccount);
    const entryMap = new Map(
      (currentDb.inputRaporEntries ?? []).map((e) => [`${e.accountId}__${e.studentId}`, e])
    );
    for (const e of normalizedEntries) {
      entryMap.set(`${e.accountId}__${e.studentId}`, e);
    }
    const nextDb: SasDatabase = {
      ...currentDb,
      school: packetSnapshot.school ?? currentDb.school,
      inputRaporAccounts: Array.from(accMap.values()),
      students: Array.from(stuMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
      inputRaporEntries: Array.from(entryMap.values()),
    };
    const saved = await restoreDatabaseApi(nextDb);
    setDatabase(saved);
    return `Impor berhasil dari @${matchedAccount.username}: ${normalizedStudents.length} siswa & ${normalizedEntries.length} entri rapor sudah tersimpan.`;
  }

  async function handleHeaderSyncClick() {
    setSyncingAllDb(true);
    setSyncDbBanner(null);
    try {
      const text = await handleSyncAllDatabases();
      setSyncDbBanner({ kind: 'success', text });
    } catch (err) {
      setSyncDbBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyinkronkan database.',
      });
    } finally {
      setSyncingAllDb(false);
    }
  }

  function handleOpenPersonalEntry(
    studentId: string,
    targetTab: 'rapor' | 'cetak',
    entryKelas?: string
  ) {
    const cleanKelas = entryKelas?.trim().toLowerCase() ?? '';
    const matchedClass = cleanKelas
      ? availableClasses.find((c) => c.trim().toLowerCase() === cleanKelas)
      : undefined;
    setSelectedClass(matchedClass ?? 'ALL');
    setSelectedStudentId(studentId);
    if (targetTab === 'cetak') {
      handleUpdatePrintOptions({
        ...databaseRef.current.printOptions,
        reportFormat: 'rapor_akhir',
      });
    }
    setActiveTab(targetTab);
  }

  async function handleOperatorSyncDatabase(): Promise<string> {
    const baseDb = databaseRef.current;
    const raporSubjects = resolveRaporAkhirSubjects(baseDb.subjects);
    const seenSubIds = new Set(baseDb.subjects.map((s) => s.id));
    const mergedSubjects = [
      ...baseDb.subjects,
      ...raporSubjects.filter((s) => !seenSubIds.has(s.id)),
    ];
    const packet = buildPersonalSyncPacket({
      accountId: authUser?.accountId,
      username: authUser?.username || 'operator',
      displayName: authUser?.displayName || authUser?.username || 'Operator',
      students: baseDb.students,
      subjects: mergedSubjects,
      inputRaporEntries: baseDb.inputRaporEntries ?? [],
    });

    if (isCloudMode) {
      const { addStudentFirestore, pullInputRaporDatabaseOnce, updateStudentFirestore } =
        await loadFirestoreDb();
      const operatorAccount = resolveCloudOperatorAccount();
      const mergedDb: SasDatabase = { ...baseDb, subjects: mergedSubjects };
      const existingById = new Map(baseDb.students.map((s) => [s.id, s]));
      let savedCount = 0;

      for (const stu of packet.students) {
        try {
          if (existingById.has(stu.id)) {
            await updateStudentFirestore(stu, mergedDb, {
              isLimitedOperator: true,
              operatorAccount,
              source: 'sync',
            });
          } else {
            const { id: _ignoreId, ...createPayload } = stu;
            void _ignoreId;
            await addStudentFirestore(createPayload, mergedDb, {
              isLimitedOperator: true,
              operatorAccount,
              source: 'sync',
            });
          }
          savedCount += 1;
        } catch (err) {
          console.warn(`Gagal menyimpan siswa akun personal (${stu.name}) ke Cloud:`, err);
        }
      }

      const freshDb = await pullInputRaporDatabaseOnce(DEFAULT_DATABASE, authUser?.accountId);
      setDatabase(freshDb);
      return `Sinkron berhasil: ${savedCount} siswa akun personal tersimpan ke database cloud (total ${freshDb.students.length} siswa, ${(freshDb.inputRaporEntries ?? []).length} entri).`;
    }

    if (packet.students.length > 0 || packet.inputRaporEntries.length > 0) {
      const synced = await syncInputRaporPacketApi({
        students: packet.students,
        inputRaporEntries: packet.inputRaporEntries,
        schoolClasses: packet.schoolClasses,
      });
      setDatabase({
        school: synced.school,
        subjects: synced.subjects,
        students: synced.students,
        printOptions: synced.printOptions ?? DEFAULT_DATABASE.printOptions,
        waliKelasAccounts: synced.waliKelasAccounts,
        inputRaporEntries: synced.inputRaporEntries ?? [],
      });
      const sheetNote = synced.sheetSynced
        ? ' dan otomatis tersimpan ke Google Sheets.'
        : synced.sheetError
          ? ` (Google Sheets belum terbarui: ${synced.sheetError})`
          : '.';
      return `Sinkron berhasil: ${synced.syncedStudents} data siswa & ${synced.syncedEntries} entri rapor dari akun personal tersimpan ke database (total ${synced.students.length} siswa)${sheetNote}`;
    }

    const data = await fetchInputRaporWorkspace();
    setDatabase({
      school: data.school,
      subjects: data.subjects,
      students: data.students,
      printOptions: data.printOptions ?? DEFAULT_DATABASE.printOptions,
      waliKelasAccounts: data.waliKelasAccounts,
      inputRaporEntries: data.inputRaporEntries ?? [],
    });
    return `Data berhasil disinkronkan (${data.students.length} siswa, ${data.subjects.length} mapel).`;
  }

  async function handleSaveGoogleSheetConfig(nextConfig: GoogleSheetLinkConfig | null) {
    setGoogleSheetConfig(nextConfig);
    const { saveGoogleSheetConfig } = await loadGoogleSheetsDb();
    saveGoogleSheetConfig(nextConfig);

    if (isCloudMode) {
      const { clearGoogleSheetConfigFirestore, saveGoogleSheetConfigFirestore } =
        await loadGoogleSheetCloudLink();
      if (nextConfig) {
        await saveGoogleSheetConfigFirestore(nextConfig);
      } else {
        await clearGoogleSheetConfigFirestore();
      }
      await (nextConfig
        ? runWithAdminServerAuth(() => saveGoogleSheetConfigApi(nextConfig))
        : runWithAdminServerAuth(() => clearGoogleSheetConfigApi())
      ).catch(() => {});
      return;
    }

    try {
      if (nextConfig) {
        await saveGoogleSheetConfigApi(nextConfig);
      } else {
        await clearGoogleSheetConfigApi();
      }
    } catch {
      // Local cache already updated; ignore transient server sync failure
    }
  }

  async function handleAddAdminEmail(email: string, label: string) {
    const { addAdminEmailFirestore } = await loadFirestoreDb();
    await addAdminEmailFirestore(email, label);
  }

  async function handleRemoveAdminEmail(email: string) {
    const { removeAdminEmailFirestore } = await loadFirestoreDb();
    await removeAdminEmailFirestore(email);
  }

  async function handleSignOut() {
    firestoreUnsubRef.current?.();
    firestoreUnsubRef.current = null;
    sheetUnsubRef.current?.();
    sheetUnsubRef.current = null;
    adminEmailsUnsubRef.current?.();
    adminEmailsUnsubRef.current = null;
    hasCheckedSheetMigrationRef.current = false;
    hasFlushedPendingScoresRef.current = false;
    hasRunOneToManyBackfillRef.current = false;
    lastPulledServerPersonalSigRef.current = '';
    lastServerSyncSigRef.current = '';
    setPendingScoresFlushed(false);
    setAdminEmailInvites([]);
    setGoogleSheetConfig(null);
    setPreviewTeacherSubjectId(null);
    setAuthToken(null);
    setAuthUser(null);
    setActiveTab('beranda');
    setSelectedClass('ALL');
    try {
      const [{ signOut }, { auth, setGoogleAccessToken }] = await Promise.all([
        import('firebase/auth'),
        loadFirebaseAuth(),
      ]);
      setGoogleAccessToken(null);
      await signOut(auth).catch(() => {});
    } catch {
      // Ignore Firebase sign-out cleanup errors
    }
  }

  function handleSelectClassAndNavigate(className: string, targetTab: ActiveTab) {
    setSelectedClass(className);
    if (className !== 'ALL') {
      const firstStudent = database.students.find(
        (s) => (s.kelas || database.school.kelas || '').trim() === className
      );
      if (firstStudent) {
        setSelectedStudentId(firstStudent.id);
      }
    }
    setPreviewTeacherSubjectId(null);
    setActiveTab(targetTab);
    setMobileMenuOpen(false);
  }

  function navigateTab(tab: ActiveTab) {
    setPreviewTeacherSubjectId(null);
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600">Memeriksa sesi login...</p>
      </div>
    );
  }

  if (!authUser) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
            <p className="text-sm text-slate-600">Memuat halaman login...</p>
          </div>
        }
      >
        <LoginScreen
          onAuthenticated={(user, selectedPeriod) => {
            if (selectedPeriod) {
              saveActiveAcademicPeriodPref(
                selectedPeriod.semester,
                selectedPeriod.tahunPelajaran
              );
              setActiveSemester(selectedPeriod.semester);
              setActiveTahunPelajaran(selectedPeriod.tahunPelajaran);
            } else {
              const savedSem = loadActiveSemesterPref();
              const savedYear = loadActiveTahunPelajaranPref();
              if (savedSem) setActiveSemester(savedSem);
              if (savedYear) setActiveTahunPelajaran(savedYear);
            }
            setAuthUser(user);
          }}
        />
      </Suspense>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <p className="text-sm font-semibold text-red-700">{loadError}</p>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900"
          >
            Kembali ke Halaman Login
          </button>
        </div>
      </div>
    );
  }

  if (!dataReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600">Memuat data penilaian...</p>
      </div>
    );
  }

  // --- Wali Kelas Portal View ---
  if (authUser.role === 'walikelas') {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
            <p className="text-sm text-slate-600">Memuat portal wali kelas...</p>
          </div>
        }
      >
        <WaliKelasPortalView
          username={authUser.username}
          displayName={authUser.displayName}
          nip={authUser.nip}
          managedClasses={waliManagedClasses.length > 0 ? waliManagedClasses : (authUser.managedClasses ?? [])}
          waliProfiles={waliProfiles}
          school={effectiveSchool}
          printOptions={database.printOptions}
          subjects={database.subjects}
          students={semesterStudents}
          onSaveStudentNotes={handleSaveWaliStudentNotes}
          onSignOut={handleSignOut}
        />
      </Suspense>
    );
  }

  // --- Limited Personal Portal View (Input Data Rapor Jadi Only) ---
  if (authUser.role === 'input_rapor') {
    const unameLower = (authUser.username || '').trim().toLowerCase();
    const uemailLower = (authUser.email || '').trim().toLowerCase();
    const matchedInputAccount = (database.inputRaporAccounts ?? []).find(
      (a) =>
        (authUser.accountId && a.id === authUser.accountId) ||
        (unameLower && a.username.trim().toLowerCase() === unameLower) ||
        (uemailLower && (a.email || '').trim().toLowerCase() === uemailLower)
    );
    const resolvedAccountStatus =
      authUser.accountStatus || matchedInputAccount?.accountStatus;
    const resolvedWaliClassName =
      resolvedAccountStatus === 'walikelas'
        ? authUser.waliClassName || matchedInputAccount?.waliClassName
        : undefined;

    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
            <p className="text-sm text-slate-600">Memuat portal Input Data Rapor Jadi...</p>
          </div>
        }
      >
        <InputRaporPortalView
          accountId={authUser.accountId}
          username={authUser.username}
          email={authUser.email}
          displayName={authUser.displayName}
          accountStatus={resolvedAccountStatus}
          waliClassName={resolvedWaliClassName}
          school={effectiveSchool}
          classes={database.classes ?? []}
          printOptions={database.printOptions}
          subjects={database.subjects}
          students={semesterStudents}
          waliKelasAccounts={database.waliKelasAccounts}
          inputRaporEntries={semesterEntries}
          activeSemester={activeSemester}
          activeTahunPelajaran={activeTahunPelajaran}
          availableSemesters={availableSemesters}
          onChangeSemester={handleChangeSemester}
          onCreateStudentReport={handleOperatorCreateStudentReport}
          onSaveExistingStudent={handleOperatorSaveStudentNow}
          onSyncNow={handleOperatorSyncDatabase}
          sheetSaveFeedback={operatorSheetFeedback}
          onSignOut={handleSignOut}
        />
      </Suspense>
    );
  }

  // --- Teacher Portal View (Guru Mata Pelajaran) ---
  if (authUser.role !== 'admin') {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
            <p className="text-sm text-slate-600">Memuat portal guru...</p>
          </div>
        }
      >
        <TeacherPortalView
          teacherUsername={authUser.username}
          teacherDisplayName={authUser.displayName}
          subjects={database.subjects}
          students={semesterStudents}
          school={effectiveSchool}
          onSaveStudentSubjectScores={handleSaveTeacherScore}
          onBatchSaveSubjectScores={handleBatchSaveTeacherScores}
          onSignOut={handleSignOut}
        />
      </Suspense>
    );
  }

  // --- Admin Direct Access to Guru Mapel Portal ---
  if (previewTeacherSubjectId) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
            <p className="text-sm text-slate-600">Memuat portal guru mapel...</p>
          </div>
        }
      >
        <TeacherPortalView
          teacherUsername={authUser.username}
          teacherDisplayName={authUser.displayName}
          subjects={database.subjects}
          students={semesterStudents}
          school={effectiveSchool}
          initialSubjectId={previewTeacherSubjectId}
          onSaveStudentSubjectScores={handleSaveTeacherScore}
          onBatchSaveSubjectScores={handleBatchSaveTeacherScores}
          onBackToAdmin={() => setPreviewTeacherSubjectId(null)}
          onSignOut={handleSignOut}
        />
      </Suspense>
    );
  }

  // --- Admin / Wali Kelas Full Workspace (Royal-Blue Portal Shell) ---
  const firstName =
    (authUser.displayName || authUser.username || 'ADMIN').trim().split(/\s+/)[0].toUpperCase();
  const classOptionsList = ['ALL', ...availableClasses];
  const currentClassIdx = Math.max(0, classOptionsList.indexOf(selectedClass));
  const classLabelShort = selectedClass === 'ALL' ? 'Semua' : selectedClass;

  function cycleHeaderClass(delta: -1 | 1) {
    if (classOptionsList.length <= 1) return;
    const nextIdx = (currentClassIdx + delta + classOptionsList.length) % classOptionsList.length;
    setSelectedClass(classOptionsList[nextIdx]);
  }

  const desktopHeaderTabs: Array<{ id: ActiveTab; label: string; icon: typeof Users }> = [
    { id: 'beranda', label: 'Beranda', icon: Home },
    { id: 'cetak', label: 'Rapor', icon: Eye },
    { id: 'input_rapor', label: 'Input Data', icon: FilePlus2 },
    { id: 'rekap', label: 'Rekap', icon: Users },
    { id: 'pengaturan', label: 'Akun', icon: Settings },
  ];

  const isBeranda = activeTab === 'beranda';
  const brandMatch = appName.trim().match(/^([^-–:]+)\s*[-–:]\s*(.+)$/);
  const headerShortTitle = brandMatch?.[1]?.trim() || appName;
  const headerSubtitle = brandMatch?.[2]?.trim() || 'Sistem Penilaian Akhir Semester';

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-slate-900 flex flex-col print:block print:min-h-0 print:bg-white print:text-slate-900">
      {/* Slide-Over Navigation Drawer (All Admin Menus) */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi aplikasi"
        >
          <div
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[292px] max-w-[85vw] h-full bg-white border-r border-slate-200 text-slate-900 flex flex-col shadow-2xl">
            <div className="px-4 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <AppBrandLogo
                  appName={headerShortTitle}
                  logoUrl={database.school.appLogoUrl}
                  logoPreset={database.school.appLogoPreset}
                  logoColor={database.school.appLogoColor}
                  size="sm"
                />
                <span className="font-display font-bold text-base tracking-tight text-slate-900 truncate">
                  {headerShortTitle}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openRenameAppModal();
                  }}
                  title="Ubah Nama & Logo Aplikasi"
                  aria-label="Ubah Nama & Logo Aplikasi"
                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 space-y-2 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-slate-900 truncate">{authUser.displayName}</p>
                <p className="text-[11px] font-mono-num text-blue-700 truncate">
                  {authUser.email ?? `@${authUser.username}`}
                </p>
                <p className="text-[11px] text-slate-500 truncate pt-0.5">
                  {database.school.namaSekolah} · {currentPeriodLabel}
                </p>
              </div>
              <div className="pt-1 space-y-2">
                <div>
                  <label
                    htmlFor="drawer-academic-year"
                    className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
                  >
                    Tahun Ajaran
                  </label>
                  <select
                    id="drawer-academic-year"
                    value={activeTahunPelajaran}
                    onChange={(e) => handleChangeAcademicPeriod(activeSemester, e.target.value)}
                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 cursor-pointer"
                  >
                    {availableTahunPelajaran.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Pilih Semester Aktif
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {availableSemesters.map((sem) => {
                      const isSelected = sem === activeSemester;
                      return (
                        <button
                          key={sem}
                          type="button"
                          onClick={() => handleChangeAcademicPeriod(sem, activeTahunPelajaran)}
                          aria-pressed={isSelected}
                          className={`flex-1 min-w-[78px] min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            isSelected
                              ? 'bg-[#2563EB] text-white shadow-xs'
                              : 'bg-white text-slate-700 border border-slate-200 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200'
                          }`}
                        >
                          Semester {sem}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {ADMIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTab(item.id)}
                    className={`w-full min-h-[42px] flex items-center gap-3 px-3 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-[#2563EB] text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-blue-600'}`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-slate-200 space-y-2">
              {activeTab !== 'pengaturan' && (
                <button
                  type="button"
                  onClick={() => navigateTab('pengaturan')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 flex items-center justify-center gap-2 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  {appsScriptConfig?.webAppUrl || googleSheetConfig
                    ? 'Google Sheets Terhubung'
                    : 'Atur Database Sheets'}
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[44px] px-3 rounded-xl bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 flex items-center justify-center gap-2 text-sm font-semibold transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Keluar
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Top Blue-Indigo-Teal Wave Hero Header */}
      <header
        className={`no-print relative overflow-hidden text-white bg-[linear-gradient(125deg,#2D3BA8_0%,#245CC8_48%,#2292C6_82%,#2FC1C4_100%)] ${
          isBeranda ? 'pb-24 sm:pb-28' : 'pb-5'
        } shadow-md`}
      >
        {/* Subtle Flowing Silk Wave Overlay */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 320"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full opacity-35"
        >
          <path
            d="M0,190 C220,120 420,250 700,150 C920,75 1060,120 1200,80 L1200,320 L0,320 Z"
            fill="rgba(255,255,255,0.18)"
          />
          <path
            d="M0,250 C260,170 500,290 790,170 C980,95 1100,165 1200,120 L1200,320 L0,320 Z"
            fill="rgba(255,255,255,0.14)"
          />
          <path
            d="M-60,90 C180,220 480,30 820,150 C1020,220 1120,160 1260,190"
            fill="none"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="2.5"
          />
        </svg>

        <div className="relative z-10 max-w-[1280px] mx-auto px-4 sm:px-6 pt-3.5 sm:pt-4 space-y-4">
          {/* Row 1: Hamburger + Greeting / Desktop Nav / Sync & Keluar */}
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Buka semua menu"
                className="min-w-[42px] min-h-[42px] -ml-1.5 rounded-xl flex items-center justify-center text-white hover:bg-white/15 active:scale-95 transition shrink-0 cursor-pointer"
              >
                <Menu className="w-6 h-6" />
              </button>
              <div className="min-w-0 leading-tight">
                <p className="text-[11px] sm:text-xs text-blue-50/95 truncate">
                  Assalamualaikum, {firstName}
                </p>
                <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white truncate">
                  {isBeranda
                    ? `Portal ${headerShortTitle}`
                    : ADMIN_NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? headerShortTitle}
                </h1>
                {isBeranda && (
                  <p className="text-[11px] text-blue-50/85 truncate">{headerSubtitle}</p>
                )}
              </div>
            </div>

            {/* Center Capsule Navigation (Desktop) */}
            <nav
              aria-label="Navigasi utama"
              className="hidden lg:flex items-center gap-1 p-1 rounded-full bg-white/15 border border-white/25 backdrop-blur-md"
            >
              {desktopHeaderTabs.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTab(item.id)}
                    className={`min-h-[38px] px-4 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-[#1D4ED8] shadow-xs'
                        : 'text-white/95 hover:bg-white/15'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Right Actions: Refresh + Keluar */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={syncingAllDb}
                onClick={() => void handleHeaderSyncClick()}
                aria-label="Sinkronkan database sekarang"
                title="Sinkronkan Database"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/15 border border-white/25 backdrop-blur-md hover:bg-white/25 flex items-center justify-center text-white transition active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${syncingAllDb ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-[40px] px-3 sm:px-3.5 rounded-xl bg-white/15 border border-white/25 backdrop-blur-md hover:bg-red-500/85 hover:border-red-400 items-center gap-1.5 text-xs font-semibold text-white transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar</span>
              </button>
            </div>
          </div>

          {/* Row 2: Identitas / Rapor Pill Switcher + Semester & Class Steppers */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="inline-flex items-center p-1 rounded-full bg-white/15 border border-white/20 backdrop-blur-md shrink-0">
              <button
                type="button"
                onClick={() => navigateTab('beranda')}
                className={`min-h-[34px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  isBeranda
                    ? 'bg-white text-[#1D4ED8] shadow-sm'
                    : 'text-white/95 hover:bg-white/10'
                }`}
              >
                Identitas
              </button>
              <button
                type="button"
                onClick={() => navigateTab('cetak')}
                className={`min-h-[34px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'cetak'
                    ? 'bg-white text-[#1D4ED8] shadow-sm'
                    : 'text-white/95 hover:bg-white/10'
                }`}
              >
                Rapor
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <div className="relative inline-flex items-center bg-white/15 border border-white/25 backdrop-blur-md rounded-full pl-3 pr-7 min-h-[38px] shrink-0 max-w-[190px] hover:bg-white/20 transition">
                <span className="text-[11px] sm:text-xs font-semibold text-white whitespace-nowrap truncate tabular-nums">
                  {currentPeriodLabel}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-blue-50 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                <select
                  aria-label="Pilih Tahun Ajaran dan Semester"
                  value={currentPeriodKey}
                  onChange={(e) => {
                    const parsed = parseAcademicPeriodValue(e.target.value);
                    if (parsed) {
                      handleChangeAcademicPeriod(parsed.semester, parsed.tahunPelajaran);
                    }
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                >
                  {availableAcademicPeriods.map((p) => (
                    <option key={p.key} value={p.key} className="text-slate-900">
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="inline-flex items-center bg-white/15 border border-white/25 backdrop-blur-md rounded-full p-0.5 sm:p-1 min-w-0">
                <button
                  type="button"
                  onClick={() => cycleHeaderClass(-1)}
                  disabled={classOptionsList.length <= 1}
                  aria-label="Kelas sebelumnya"
                  className="min-w-[30px] sm:min-w-[32px] min-h-[32px] rounded-full flex items-center justify-center text-white hover:bg-white/15 disabled:opacity-40 transition shrink-0 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="px-1.5 sm:px-2.5 text-center leading-tight min-w-[60px] max-w-[125px]">
                  <p className="text-xs font-bold text-white truncate tabular-nums">
                    {classLabelShort}
                  </p>
                  <p className="text-[10px] text-blue-50/90 truncate">Kelas Aktif</p>
                </div>
                <button
                  type="button"
                  onClick={() => cycleHeaderClass(1)}
                  disabled={classOptionsList.length <= 1}
                  aria-label="Kelas berikutnya"
                  className="min-w-[30px] sm:min-w-[32px] min-h-[32px] rounded-full flex items-center justify-center text-white hover:bg-white/15 disabled:opacity-40 transition shrink-0 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        className={`flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 pb-20 md:pb-10 print:p-0 print:max-w-none print:m-0 ${
          isBeranda ? '-mt-20 sm:-mt-24 space-y-5' : 'pt-5 space-y-4'
        }`}
      >
        {syncDbBanner && (
          <div
            className={`no-print relative z-20 px-4 py-3 rounded-2xl border text-xs flex flex-wrap items-center justify-between gap-3 shadow-sm ${
              syncDbBanner.kind === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
              <span className="font-medium">{syncDbBanner.text}</span>
              {syncDbBanner.kind === 'success' && semesterEntries.length > 0 && (() => {
                const allPersonalEntries = [...semesterEntries].sort((a, b) =>
                  (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
                );
                const latestEntry = allPersonalEntries[0];
                const showAllBtn =
                  allPersonalEntries.length > 1 ||
                  (database.inputRaporAccounts ?? []).length > allPersonalEntries.length;
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenPersonalEntry(latestEntry.studentId, 'rapor', latestEntry.kelas)
                      }
                      className="px-2.5 py-1 text-[11px] font-semibold text-blue-800 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 whitespace-nowrap cursor-pointer"
                    >
                      Lihat: {latestEntry.studentName} ({latestEntry.kelas})
                    </button>
                    {showAllBtn && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('akun_input_rapor')}
                        className="px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                      >
                        Lihat Akun &amp; Entri ({allPersonalEntries.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenPersonalEntry(latestEntry.studentId, 'cetak', latestEntry.kelas)
                      }
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] whitespace-nowrap cursor-pointer"
                    >
                      Pratinjau &amp; Cetak
                    </button>
                  </div>
                );
              })()}
            </div>
            <button
              type="button"
              onClick={() => setSyncDbBanner(null)}
              aria-label="Tutup pesan sinkronisasi"
              className="p-0.5 rounded hover:bg-black/5 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <Suspense
          fallback={
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-xs">
              <p className="text-sm text-slate-600">Memuat modul...</p>
            </div>
          }
        >
          {activeTab === 'beranda' && (
            <AdminBerandaView
              appName={appName}
              school={effectiveSchool}
              students={semesterStudents}
              subjects={database.subjects}
              availableClasses={availableClasses}
              selectedClass={selectedClass}
              selectedStudent={selectedStudent ?? null}
              authUser={authUser}
              syncingAllDb={syncingAllDb}
              isCloudMode={isCloudMode}
              googleSheetConfig={googleSheetConfig}
              appsScriptAutoSync={Boolean(appsScriptConfig?.autoSyncEnabled && appsScriptConfig?.webAppUrl)}
              inputRaporAccountCount={(database.inputRaporAccounts ?? []).length}
              inputRaporEntryCount={semesterEntries.length}
              activeSemester={activeSemester}
              activeTahunPelajaran={activeTahunPelajaran}
              availableSemesters={availableSemesters}
              availableAcademicPeriods={availableAcademicPeriods}
              onChangeSemester={handleChangeSemester}
              onChangeAcademicPeriod={handleChangeAcademicPeriod}
              searchTriggerNonce={berandaSearchNonce}
              onSelectClass={(cls) => setSelectedClass(cls)}
              onSelectStudent={(id) => setSelectedStudentId(id)}
              onNavigateTab={(tab) => navigateTab(tab)}
              onEditStudent={(id) => {
                setSelectedStudentId(id);
                setActiveTab('input_rapor');
              }}
              onPrintStudent={(id) => {
                const target = semesterStudents.find((s) => s.id === id);
                if (target) {
                  setSelectedClass(target.kelas || effectiveSchool.kelas);
                }
                setSelectedStudentId(id);
                setActiveTab('cetak');
              }}
              onAddNewStudent={() => setActiveTab('input_rapor')}
              onSyncNow={() => void handleHeaderSyncClick()}
            />
          )}

          {activeTab !== 'beranda' && (
            <div className="rounded-2xl bg-white text-slate-900 p-4 sm:p-6 shadow-sm border border-slate-200/80 space-y-4 print:bg-white print:p-0 print:rounded-none print:border-0 print:shadow-none print:space-y-0">
              <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 truncate">{TAB_DESCRIPTIONS[activeTab]}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => navigateTab('beranda')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Home className="w-3.5 h-3.5" />
                    Kembali ke Beranda
                  </button>
                  {activeTab !== 'pengaturan' && (
                    <button
                      type="button"
                      onClick={() => navigateTab('pengaturan')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      {googleSheetConfig ? 'Sheets Terhubung' : 'Database Sheets'}
                    </button>
                  )}
                </div>
              </div>

              {activeTab === 'kelas' && (
                <ClassMenuView
                  students={semesterStudents}
                  subjects={database.subjects}
                  school={effectiveSchool}
                  selectedClass={selectedClass}
                  waliKelasAccounts={database.waliKelasAccounts ?? []}
                  onSelectClassAndNavigate={handleSelectClassAndNavigate}
                  onUpdateSchool={handleUpdateSchool}
                />
              )}

            {activeTab === 'rekap' && (
              <ClassLedgerView
                students={semesterStudents}
                subjects={database.subjects}
                school={effectiveSchool}
                selectedStudentId={selectedStudent?.id ?? ''}
                selectedClass={selectedClass}
                availableClasses={availableClasses}
                inputRaporEntries={semesterEntries}
                onSelectClass={setSelectedClass}
                onSelectAndEdit={(id) => {
                  setSelectedStudentId(id);
                  setActiveTab('siswa');
                }}
                onSelectAndPrint={(id) => {
                  const target = semesterStudents.find((s) => s.id === id);
                  const hasPersonalOrFinal =
                    Boolean(target?.lastInputByUsername) ||
                    semesterEntries.some((e) => e.studentId === id);
                  if (hasPersonalOrFinal) {
                    handleOpenPersonalEntry(id, 'cetak', target?.kelas);
                  } else {
                    setSelectedStudentId(id);
                    setActiveTab('cetak');
                  }
                }}
                onOpenPersonalEntry={handleOpenPersonalEntry}
                onOpenInputRaporTab={() => setActiveTab('akun_input_rapor')}
                onAddStudent={handleAddStudent}
                onDeleteStudent={handleDeleteStudent}
              />
            )}

            {activeTab === 'import' && (
              <ImportStudentsView
                students={semesterStudents}
                school={effectiveSchool}
                availableClasses={availableClasses}
                selectedClass={selectedClass}
                onImportStudents={handleImportStudents}
                onCreateClass={handleCreateClass}
                onGoToLedger={() => setActiveTab('rekap')}
              />
            )}

            {activeTab === 'siswa' && (
              <StudentEditorView
                students={semesterStudents}
                selectedStudent={selectedStudent}
                subjects={database.subjects}
                school={effectiveSchool}
                selectedClass={selectedClass}
                availableClasses={availableClasses}
                onSelectClass={setSelectedClass}
                onSelectStudent={setSelectedStudentId}
                onUpdateStudent={handleUpdateStudent}
                onSaveStudentNow={handleSaveStudentNow}
                onPrintStudent={(id) => {
                  setSelectedStudentId(id);
                  setActiveTab('cetak');
                }}
                onOpenWaliKelasTab={() => setActiveTab('walikelas')}
              />
            )}

            {activeTab === 'input_rapor' && (
              <FinalReportInputView
                students={semesterStudents}
                subjects={database.subjects}
                school={effectiveSchool}
                selectedClass={selectedClass}
                availableClasses={availableClasses}
                waliKelasAccounts={database.waliKelasAccounts ?? []}
                onSelectClass={setSelectedClass}
                onCreateStudentReport={handleCreateStudentReport}
                onSaveExistingStudent={handleSaveStudentNow}
                onUpdateSubjects={handleUpdateSubjects}
                onSaveSubjectsNow={handleSaveSubjectsNow}
                onPrintFinalReport={(id) => {
                  setSelectedStudentId(id);
                  handleUpdatePrintOptions({
                    ...database.printOptions,
                    reportFormat: 'rapor_akhir',
                  });
                  setActiveTab('cetak');
                }}
                onUpdateKotaTanggal={(nextKotaTanggal) =>
                  handleUpdateSchool({ ...database.school, kotaTanggal: nextKotaTanggal })
                }
                onUpdateKepalaSekolah={(next) =>
                  handleUpdateSchool({
                    ...database.school,
                    kepalaSekolahNama: next.nama,
                    kepalaSekolahNip: next.nip,
                  })
                }
              />
            )}

            {activeTab === 'erapor_k13' && (
              <FormatK13View
                students={semesterStudents}
                subjects={database.subjects}
                school={effectiveSchool}
                selectedClass={selectedClass}
                availableClasses={availableClasses}
                waliKelasAccounts={database.waliKelasAccounts ?? []}
                appsScriptConfig={appsScriptConfig}
                onCreateStudentReport={handleCreateStudentReport}
                onSaveExistingStudent={handleSaveStudentNow}
                onUpdateKepalaSekolah={(next) =>
                  handleUpdateSchool({
                    ...database.school,
                    kepalaSekolahNama: next.nama,
                    kepalaSekolahNip: next.nip,
                  })
                }
              />
            )}

            {activeTab === 'identitas_siswa' && (
              <IdentitasSiswaView
                students={semesterStudents}
                subjects={database.subjects}
                school={effectiveSchool}
                selectedClass={selectedClass}
                availableClasses={availableClasses}
                appsScriptConfig={appsScriptConfig}
                onCreateStudentReport={handleCreateStudentReport}
                onSaveExistingStudent={handleSaveStudentNow}
                onUpdateKotaTanggal={(nextKotaTanggal) =>
                  handleUpdateSchool({ ...database.school, kotaTanggal: nextKotaTanggal })
                }
                onUpdateKepalaSekolah={(next) =>
                  handleUpdateSchool({
                    ...database.school,
                    kepalaSekolahNama: next.nama,
                    kepalaSekolahNip: next.nip,
                  })
                }
              />
            )}

            {activeTab === 'rapor' && (
              <FinalReportEditorView
                students={semesterStudents}
                selectedStudent={selectedStudent}
                subjects={database.subjects}
                school={effectiveSchool}
                selectedClass={selectedClass}
                availableClasses={availableClasses}
                waliKelasAccounts={database.waliKelasAccounts ?? []}
                onSelectClass={setSelectedClass}
                onSelectStudent={setSelectedStudentId}
                onUpdateStudent={handleUpdateStudent}
                onSaveStudentNow={handleSaveStudentNow}
                onPrintFinalReport={(id) => {
                  setSelectedStudentId(id);
                  handleUpdatePrintOptions({
                    ...database.printOptions,
                    reportFormat: 'rapor_akhir',
                  });
                  setActiveTab('cetak');
                }}
                onUpdateKotaTanggal={(nextKotaTanggal) =>
                  handleUpdateSchool({ ...database.school, kotaTanggal: nextKotaTanggal })
                }
                onUpdateKepalaSekolah={(next) =>
                  handleUpdateSchool({
                    ...database.school,
                    kepalaSekolahNama: next.nama,
                    kepalaSekolahNip: next.nip,
                  })
                }
              />
            )}

            {activeTab === 'gabung' && (
              <SubjectMergeView
                students={semesterStudents}
                subjects={database.subjects}
                school={effectiveSchool}
                selectedClass={selectedClass}
                availableClasses={availableClasses}
                onSelectClass={setSelectedClass}
                onUpdateStudents={handleUpdateStudents}
              />
            )}

            {activeTab === 'guru' && (
              <TeacherAccountsView
                appName={appName}
                subjects={database.subjects}
                students={semesterStudents}
                isCloudMode={isCloudMode}
                onSaveSubjectAccount={handleSaveSubjectAccount}
                onSaveAllSubjectAccounts={handleSaveAllSubjectAccounts}
                onBulkProvision={handleBulkProvision}
                onOpenTeacherPortal={(subjectId) => setPreviewTeacherSubjectId(subjectId)}
              />
            )}

            {activeTab === 'walikelas' && (
              <WaliKelasAccountsView
                accounts={database.waliKelasAccounts ?? []}
                availableClasses={availableClasses}
                availableTahunPelajaran={availableTahunPelajaran}
                students={semesterStudents}
                subjects={database.subjects}
                school={effectiveSchool}
                isCloudMode={isCloudMode}
                onChangeTahunPelajaran={(nextYear) =>
                  handleChangeAcademicPeriod(activeSemester, nextYear)
                }
                onSaveWaliAccount={handleSaveWaliAccount}
                onSaveAllWaliAccounts={handleSaveAllWaliAccounts}
                onBulkProvision={handleBulkProvisionWali}
                onUpdateStudent={handleUpdateStudent}
                onSaveStudentNow={handleSaveStudentNow}
              />
            )}

            {activeTab === 'akun_input_rapor' && (
              <InputRaporAccountsView
                appName={appName}
                accounts={database.inputRaporAccounts ?? []}
                entries={semesterEntries}
                subjects={database.subjects}
                waliAccounts={database.waliKelasAccounts ?? []}
                availableClasses={availableClasses}
                activeTahunPelajaran={activeTahunPelajaran}
                isCloudMode={isCloudMode}
                onSaveAccount={handleSaveInputRaporAccount}
                onDeleteAccount={handleDeleteInputRaporAccount}
                onSyncAllDatabases={handleSyncAllDatabases}
                onImportPersonalSyncPacket={handleImportPersonalSyncPacket}
                onOpenFinalReport={(studentId, entryKelas) =>
                  handleOpenPersonalEntry(studentId, 'rapor', entryKelas)
                }
                onOpenPrintPreview={(studentId, entryKelas) =>
                  handleOpenPersonalEntry(studentId, 'cetak', entryKelas)
                }
              />
            )}

            {activeTab === 'cetak' && (
              <PrintPreviewView
                students={semesterStudents}
                selectedStudentId={selectedStudent?.id ?? ''}
                school={effectiveSchool}
                subjects={database.subjects}
                printOptions={database.printOptions}
                selectedClass={selectedClass}
                availableClasses={availableClasses}
                waliKelasAccounts={database.waliKelasAccounts ?? []}
                inputRaporEntries={semesterEntries}
                onSelectClass={setSelectedClass}
                onSelectStudent={setSelectedStudentId}
                onUpdatePrintOptions={handleUpdatePrintOptions}
                onUpdateKotaTanggal={(nextKotaTanggal) =>
                  handleUpdateSchool({ ...database.school, kotaTanggal: nextKotaTanggal })
                }
                onUpdateKepalaSekolah={(next) =>
                  handleUpdateSchool({
                    ...database.school,
                    kepalaSekolahNama: next.nama,
                    kepalaSekolahNip: next.nip,
                  })
                }
              />
            )}

            {activeTab === 'profil' && (
              <AppProfileView
                school={database.school}
                authUser={authUser}
                onSaveSchoolNow={handleSaveSchoolNow}
                onUploadLogo={handleUploadBrandLogo}
                onClearUploadedLogo={handleClearUploadedLogo}
                onOpenSettings={() => setActiveTab('pengaturan')}
              />
            )}

            {activeTab === 'pengaturan' && (
              <SettingsView
                database={database}
                onUpdateSchool={handleUpdateSchool}
                onSaveSchoolNow={handleSaveSchoolNow}
                onUpdateSubjects={handleUpdateSubjects}
                onSaveSubjectsNow={handleSaveSubjectsNow}
                onRestoreDatabase={handleRestoreDatabase}
                onResetDefault={handleResetDefault}
                googleSheetConfig={googleSheetConfig}
                appsScriptConfig={appsScriptConfig}
                onAppsScriptConfigChange={(next) => {
                  setAppsScriptConfig(next);
                  if (next?.lastSyncedAt) {
                    lastAppsScriptSigRef.current = computeDatabaseSignature(databaseRef.current);
                  }
                  if (next?.webAppUrl) {
                    if (isCloudMode) {
                      void loadGoogleSheetCloudLink()
                        .then(({ saveAppsScriptConfigFirestore }) =>
                          saveAppsScriptConfigFirestore(next)
                        )
                        .catch(() => {});
                    }
                    void (isCloudMode
                      ? runWithAdminServerAuth(() => saveAppsScriptConfigApi(next))
                      : saveAppsScriptConfigApi(next)
                    ).catch(() => {});
                  } else {
                    if (isCloudMode) {
                      void loadGoogleSheetCloudLink()
                        .then(({ clearAppsScriptConfigFirestore }) =>
                          clearAppsScriptConfigFirestore()
                        )
                        .catch(() => {});
                    }
                    void (isCloudMode
                      ? runWithAdminServerAuth(() => clearAppsScriptConfigApi())
                      : clearAppsScriptConfigApi()
                    ).catch(() => {});
                  }
                }}
                isCloudMode={isCloudMode}
                onSaveGoogleSheetConfig={handleSaveGoogleSheetConfig}
                adminEmailInvites={adminEmailInvites}
                isPrimaryAdmin={isPrimaryAdmin}
                canManageAdmins={canManageAdmins}
                currentUserEmail={authUser.email ?? ''}
                onAddAdminEmail={handleAddAdminEmail}
                onRemoveAdminEmail={handleRemoveAdminEmail}
              />
            )}
          </div>
          )}
        </Suspense>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi bawah"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/80 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-14 items-center">
          <button
            type="button"
            onClick={() => navigateTab('beranda')}
            aria-label="Beranda"
            className={`h-full flex items-center justify-center transition cursor-pointer ${
              isBeranda ? 'text-[#1D4ED8]' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Home className={`w-6 h-6 ${isBeranda ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (!isBeranda) {
                navigateTab('beranda');
              }
              setBerandaSearchNonce(Date.now());
            }}
            aria-label="Cari siswa"
            className="h-full flex items-center justify-center text-slate-500 hover:text-[#1D4ED8] transition cursor-pointer"
          >
            <Search className="w-6 h-6 stroke-[1.75]" />
          </button>
          <button
            type="button"
            onClick={() => navigateTab('cetak')}
            aria-label="Rapor dan cetak"
            className={`h-full flex items-center justify-center transition cursor-pointer ${
              activeTab === 'cetak' ? 'text-[#1D4ED8]' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileText className={`w-6 h-6 ${activeTab === 'cetak' ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
          </button>
          <button
            type="button"
            onClick={() => navigateTab('pengaturan')}
            aria-label="Pengaturan"
            className={`h-full flex items-center justify-center transition cursor-pointer ${
              activeTab === 'pengaturan' ? 'text-[#1D4ED8]' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Settings className={`w-6 h-6 ${activeTab === 'pengaturan' ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
          </button>
        </div>
      </nav>

      {renameModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rename-app-modal-title"
        >
          <div className="bg-white text-slate-900 border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="rename-app-modal-title" className="text-sm font-semibold text-slate-900">
                  Ubah Nama Aplikasi
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Untuk mengubah logo atau ikon aplikasi, buka menu{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setRenameModalOpen(false);
                      setActiveTab('profil');
                    }}
                    className="font-medium text-blue-800 hover:underline"
                  >
                    Profil Aplikasi
                  </button>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRenameModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRenameAppSubmit} className="space-y-4">
              <div>
                <label htmlFor="modal-app-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Aplikasi Baru
                </label>
                <input
                  id="modal-app-name"
                  type="text"
                  maxLength={60}
                  required
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => {
                    setRenameDraft(e.target.value);
                    if (renameError) setRenameError(null);
                  }}
                  placeholder={`Contoh: ${DEFAULT_APP_NAME} SMAN 2`}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>

              {renameError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {renameError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={renameSaving}
                  onClick={() => setRenameDraft(DEFAULT_APP_NAME)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Bawaan ({DEFAULT_APP_NAME})
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={renameSaving}
                    onClick={() => setRenameModalOpen(false)}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={renameSaving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {renameSaving ? 'Menyimpan...' : 'Simpan Nama'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
