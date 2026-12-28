import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FileText,
  GraduationCap,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Type,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {
  DEFAULT_REPORT_FONT_SIZE,
  REPORT_FONT_SIZE_OPTIONS,
  getAppName,
  normalizeReportFontSize,
  normalizeStudentEnrollmentForRapor,
  resolveRaporAkhirSubjects,
} from '../constants/defaultData';
import {
  InputRaporEntry,
  PersonalAccountStatus,
  PrintOptions,
  SchoolClass,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
  getPersonalAccountStatusLabel,
} from '../types/sas';
import { AppBrandLogo } from './AppBrandLogo';
import { FinalReportInputView } from './FinalReportInputView';
import { PrintableFinalReportSheet } from './PrintableFinalReportSheet';
import {
  buildPersonalSyncPacket,
  encodePersonalSyncCode,
  savePersonalLocalBackup,
} from '../utils/personalSyncPacket';
import { matchesAcademicPeriod, resolveWaliAccountForClass } from '../utils/semesterFilter';

type PortalTab = 'beranda' | 'rapor' | 'input' | 'kirim' | 'akun';

interface InputRaporPortalViewProps {
  accountId?: string;
  username: string;
  email?: string;
  displayName: string;
  accountStatus?: PersonalAccountStatus;
  waliClassName?: string;
  school: SchoolConfig;
  classes?: SchoolClass[];
  printOptions: PrintOptions;
  subjects: Subject[];
  students: Student[];
  waliKelasAccounts?: WaliKelasAccount[];
  inputRaporEntries?: InputRaporEntry[];
  activeSemester?: string;
  activeTahunPelajaran?: string;
  availableSemesters?: string[];
  onChangeSemester?: (nextSemester: string) => void;
  onCreateStudentReport: (studentData: Omit<Student, 'id'>) => Promise<Student>;
  onSaveExistingStudent: (updated: Student) => Promise<void>;
  onSyncNow?: () => Promise<string>;
  sheetSaveFeedback?: { type: 'success' | 'error'; text: string; nonce: number } | null;
  onSignOut: () => void;
}

function sanitizeFileSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

function getInitials(raw: string): string {
  const parts = raw
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'RS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function normalizeAlphaKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function splitBrandDisplay(appName: string): { shortTitle: string; subtitle: string } {
  const trimmed = appName.trim();
  const match = trimmed.match(/^([^-–:]+)\s*[-–:]\s*(.+)$/);
  if (match && match[1].trim() && match[2].trim()) {
    return { shortTitle: match[1].trim(), subtitle: match[2].trim() };
  }
  return { shortTitle: trimmed || 'RaporSAS', subtitle: 'Sistem Penilaian Akhir Semester' };
}

function getGreetingName(primaryName: string, fallback: string): string {
  const cleaned = primaryName.trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback.toUpperCase();
  if (parts[0].replace(/\./g, '').length <= 2 && parts[1]) {
    return `${parts[0]} ${parts[1]}`.toUpperCase();
  }
  return parts[0].toUpperCase();
}

function countFilledSubjects(student: Student): number {
  const finalScores = student.finalScores ?? {};
  let count = 0;
  for (const val of Object.values(finalScores)) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      count += 1;
    }
  }
  if (count > 0) return count;
  for (const arr of Object.values(student.scores ?? {})) {
    if (Array.isArray(arr) && arr.some((n) => typeof n === 'number' && Number.isFinite(n))) {
      count += 1;
    }
  }
  return count;
}

export function InputRaporPortalView({
  accountId,
  username,
  email,
  displayName,
  accountStatus,
  waliClassName,
  school,
  classes = [],
  printOptions,
  subjects,
  students,
  waliKelasAccounts = [],
  inputRaporEntries = [],
  activeSemester,
  activeTahunPelajaran,
  availableSemesters = ['1', '2'],
  onChangeSemester,
  onCreateStudentReport,
  onSaveExistingStudent,
  onSyncNow,
  sheetSaveFeedback = null,
  onSignOut,
}: InputRaporPortalViewProps) {
  const [portalTab, setPortalTab] = useState<PortalTab>('beranda');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => students[0]?.id ?? '');
  const [printScope, setPrintScope] = useState<'single' | 'all'>('single');
  const [startPageNo, setStartPageNo] = useState<number>(1);
  const [syncingData, setSyncingData] = useState(false);
  const [copiedSyncCode, setCopiedSyncCode] = useState(false);
  const [syncPacketTick, setSyncPacketTick] = useState(0);
  const [sessionTouchedStudentIds, setSessionTouchedStudentIds] = useState<string[]>([]);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const hasCustomizedOptionsRef = useRef(false);
  const menuScrollRef = useRef<HTMLDivElement>(null);
  const [localPrintOptions, setLocalPrintOptions] = useState<PrintOptions>(() => ({
    ...printOptions,
    reportFormat: 'rapor_akhir',
  }));
  const [inputExternalTarget, setInputExternalTarget] = useState<{
    mode: 'new' | 'existing';
    studentId?: string;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    if (!sheetSaveFeedback) return;
    if (sheetSaveFeedback.type === 'success') {
      setActionError(null);
      setActionNotice(sheetSaveFeedback.text);
    } else {
      setActionNotice(null);
      setActionError(sheetSaveFeedback.text);
    }
  }, [sheetSaveFeedback?.nonce]);

  useEffect(() => {
    if (hasCustomizedOptionsRef.current) return;
    setLocalPrintOptions({
      ...printOptions,
      reportFormat: 'rapor_akhir',
    });
  }, [
    printOptions.showOverallAverageRow,
    printOptions.showQrSignatures,
    printOptions.showParentSignLine,
    printOptions.paperSize,
    printOptions.fontSize,
  ]);

  const effectiveSubjects = useMemo(() => resolveRaporAkhirSubjects(subjects), [subjects]);

  const effectiveStudents = useMemo(
    () =>
      students.map((s) => normalizeStudentEnrollmentForRapor(s, subjects, effectiveSubjects)),
    [students, subjects, effectiveSubjects]
  );

  const myAccountEntries = useMemo(() => {
    const targetUser = username.trim().toLowerCase();
    return inputRaporEntries.filter((entry) => {
      if (accountId && entry.accountId === accountId) return true;
      return (entry.accountUsername || '').trim().toLowerCase() === targetUser;
    });
  }, [inputRaporEntries, accountId, username]);

  const currentFontSize = normalizeReportFontSize(localPrintOptions.fontSize);
  const appName = getAppName(school.appName);
  const { shortTitle: appShortTitle, subtitle: appSubtitle } = splitBrandDisplay(appName);

  const currentSemesterKey = String(activeSemester ?? school.semester ?? '2').trim();
  const currentTahunKey = String(activeTahunPelajaran ?? school.tahunPelajaran ?? '').trim();

  const syncPacket = useMemo(
    () =>
      buildPersonalSyncPacket({
        accountId,
        username,
        displayName,
        students,
        subjects: effectiveSubjects,
        inputRaporEntries,
      }),
    [accountId, username, displayName, students, effectiveSubjects, inputRaporEntries, syncPacketTick]
  );

  // Filter localStorage backup records strictly to the active semester & academic year
  // so stale offline records from another period never leak into the current view.
  const periodSyncStudents = useMemo(
    () =>
      syncPacket.students.filter((s) =>
        matchesAcademicPeriod(
          s.semester,
          s.tahunPelajaran,
          currentSemesterKey,
          currentTahunKey,
          school.semester,
          school.tahunPelajaran
        )
      ),
    [
      syncPacket.students,
      currentSemesterKey,
      currentTahunKey,
      school.semester,
      school.tahunPelajaran,
    ]
  );

  // Match this personal account strictly to its own student record(s)
  const myOwnStudents = useMemo(() => {
    const displayKey = normalizeAlphaKey(displayName);
    const userKey = normalizeAlphaKey(username);

    // 1. Exact alphanumeric match on account full name (e.g. "AJIANSYAH AKBAR" -> "AJIANSYAH AKBAR")
    if (displayKey.length >= 2) {
      const exactDisplay = effectiveStudents.filter(
        (s) => normalizeAlphaKey(s.name) === displayKey
      );
      if (exactDisplay.length > 0) return exactDisplay;
    }

    // 2. Exact alphanumeric match on username (e.g. "ahmadwildan" -> "AHMAD WILDAN")
    if (userKey.length >= 3) {
      const exactUser = effectiveStudents.filter(
        (s) => normalizeAlphaKey(s.name) === userKey
      );
      if (exactUser.length > 0) return exactUser;
    }

    // 3. Unambiguous prefix / contains match preferring displayName over username
    const findFuzzy = (key: string): Student[] => {
      if (key.length < 3) return [];
      const prefixMatches = effectiveStudents.filter((s) => {
        const sk = normalizeAlphaKey(s.name);
        return sk.length >= 3 && (sk.startsWith(key) || (key.length >= 5 && key.startsWith(sk)));
      });
      if (key.length === 3) {
        return prefixMatches.length === 1 ? prefixMatches : [];
      }
      if (prefixMatches.length > 0) return prefixMatches;
      if (key.length >= 5) {
        const containsMatches = effectiveStudents.filter((s) =>
          normalizeAlphaKey(s.name).includes(key)
        );
        if (containsMatches.length > 0) return containsMatches;
      }
      return [];
    };

    const fuzzyDisplay = findFuzzy(displayKey);
    if (fuzzyDisplay.length > 0) return fuzzyDisplay;

    const fuzzyUser = findFuzzy(userKey);
    if (fuzzyUser.length > 0) return fuzzyUser;

    // 4. Fallback only when zero name matches exist in the roster
    const targetUser = username.trim().toLowerCase();
    const ownedIds = new Set<string>(sessionTouchedStudentIds);
    for (const e of myAccountEntries) {
      if (e.studentId) ownedIds.add(e.studentId);
    }
    for (const s of periodSyncStudents) {
      if (s.id) ownedIds.add(s.id);
    }
    const byId = new Map<string, Student>();
    for (const s of effectiveStudents) {
      const isOwnedByMeta =
        (Boolean(accountId) && s.lastInputByAccountId === accountId) ||
        (Boolean(targetUser) && (s.lastInputByUsername || '').trim().toLowerCase() === targetUser);
      if (ownedIds.has(s.id) || isOwnedByMeta) {
        byId.set(s.id, s);
      }
    }
    for (const s of periodSyncStudents) {
      if (!byId.has(s.id)) {
        byId.set(s.id, normalizeStudentEnrollmentForRapor(s, subjects, effectiveSubjects));
      }
    }
    return Array.from(byId.values());
  }, [
    effectiveStudents,
    displayName,
    username,
    accountId,
    subjects,
    effectiveSubjects,
    myAccountEntries,
    periodSyncStudents,
    sessionTouchedStudentIds,
  ]);

  const hasOwnStudentRecord = myOwnStudents.length > 0;

  const availableClasses = useMemo(() => {
    const byLower = new Map<string, string>();
    const add = (raw?: string) => {
      const cleaned = (raw ?? '').trim();
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (!byLower.has(key)) byLower.set(key, cleaned);
    };
    if (hasOwnStudentRecord) {
      for (const st of myOwnStudents) add(st.kelas || school.kelas);
      return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
    }
    add(school.kelas);
    for (const c of school.classes ?? []) add(c);
    for (const cls of classes) add(cls.name);
    for (const w of waliKelasAccounts) add(w.className);
    return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
  }, [hasOwnStudentRecord, myOwnStudents, school.kelas, school.classes, classes, waliKelasAccounts]);

  useEffect(() => {
    if (availableClasses.length === 1 && selectedClass !== availableClasses[0]) {
      setSelectedClass(availableClasses[0]);
    } else if (availableClasses.length > 1 && selectedClass !== 'ALL' && !availableClasses.includes(selectedClass)) {
      setSelectedClass('ALL');
    }
  }, [availableClasses, selectedClass]);

  const classStudents = useMemo(() => {
    if (selectedClass === 'ALL' || availableClasses.length <= 1) return myOwnStudents;
    const targetCls = selectedClass.trim().toLowerCase();
    return myOwnStudents.filter(
      (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls
    );
  }, [myOwnStudents, selectedClass, availableClasses.length, school.kelas]);

  useEffect(() => {
    if (classStudents.length === 0) return;
    if (!selectedStudentId || !classStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(classStudents[0].id);
    }
  }, [classStudents, selectedStudentId]);

  const myFilledStudents = useMemo(() => {
    const targetUser = username.trim().toLowerCase();
    const ownedIds = new Set<string>(sessionTouchedStudentIds);
    for (const e of myAccountEntries) {
      if (e.studentId) ownedIds.add(e.studentId);
    }
    for (const s of periodSyncStudents) {
      if (s.id) ownedIds.add(s.id);
    }
    return myOwnStudents.filter((s) => {
      const isOwnedByMeta =
        (Boolean(accountId) && s.lastInputByAccountId === accountId) ||
        (Boolean(targetUser) && (s.lastInputByUsername || '').trim().toLowerCase() === targetUser);
      return ownedIds.has(s.id) || isOwnedByMeta || countFilledSubjects(s) > 0;
    });
  }, [
    myOwnStudents,
    myAccountEntries,
    periodSyncStudents,
    accountId,
    username,
    sessionTouchedStudentIds,
  ]);

  const myFilledIds = useMemo(
    () => new Set(myFilledStudents.map((s) => s.id)),
    [myFilledStudents]
  );

  const myClassFilledStudents = useMemo(() => {
    if (selectedClass === 'ALL' || availableClasses.length <= 1) return myFilledStudents;
    const targetCls = selectedClass.trim().toLowerCase();
    return myFilledStudents.filter(
      (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls
    );
  }, [myFilledStudents, selectedClass, availableClasses.length, school.kelas]);

  const previewTargetStudents =
    myClassFilledStudents.length > 0 ? myClassFilledStudents : myFilledStudents;

  const selectedPreviewStudent =
    previewTargetStudents.find((s) => s.id === selectedStudentId) ?? previewTargetStudents[0];

  const sheetsToRender =
    printScope === 'all'
      ? previewTargetStudents
      : selectedPreviewStudent
        ? [selectedPreviewStudent]
        : [];

  function scrollQuickMenu(direction: -1 | 1) {
    const el = menuScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 220, behavior: 'smooth' });
  }

  function updateLocalPrintOptions(updater: (prev: PrintOptions) => PrintOptions) {
    hasCustomizedOptionsRef.current = true;
    setLocalPrintOptions((prev) => ({
      ...updater(prev),
      reportFormat: 'rapor_akhir',
    }));
  }

  function handleChangeFontSize(nextSize: number) {
    updateLocalPrintOptions((prev) => ({
      ...prev,
      fontSize: normalizeReportFontSize(nextSize),
    }));
  }

  const selectedStudent =
    classStudents.find((s) => s.id === selectedStudentId) ?? classStudents[0] ?? myOwnStudents[0];

  function handleEditStudent(studentId?: string) {
    setInputExternalTarget({
      mode: 'existing',
      studentId: studentId || selectedStudent?.id,
      nonce: Date.now(),
    });
    setDrawerOpen(false);
    setPortalTab('input');
  }

  function handleCreateNewStudent() {
    if (hasOwnStudentRecord) {
      handleEditStudent(myOwnStudents[0]?.id);
      return;
    }
    setInputExternalTarget({
      mode: 'new',
      nonce: Date.now(),
    });
    setDrawerOpen(false);
    setPortalTab('input');
  }

  function handleOpenStudentRapor(studentId: string) {
    setSelectedStudentId(studentId);
    setPrintScope('single');
    setDrawerOpen(false);
    setPortalTab('rapor');
  }

  async function handleTriggerSync() {
    if (!onSyncNow) {
      setPortalTab('kirim');
      return;
    }
    setSyncingData(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const msg = await onSyncNow();
      setSyncPacketTick((t) => t + 1);
      setActionNotice(msg);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menyinkronkan data.');
    } finally {
      setSyncingData(false);
    }
  }

  function handleDownloadSyncPacket() {
    setActionError(null);
    setActionNotice(null);
    if (syncPacket.students.length === 0 && syncPacket.inputRaporEntries.length === 0) {
      setActionError(
        'Belum ada data siswa/rapor untuk dikirim. Simpan minimal 1 siswa terlebih dahulu.'
      );
      return;
    }
    const json = JSON.stringify(syncPacket, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeUser = sanitizeFileSegment(username, 'operator');
    const fileName = `raporsas-sync-${safeUser}.json`;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setActionNotice(
      `Paket "${fileName}" (${syncPacket.students.length} siswa) berhasil diunduh. Kirim file ini ke Admin untuk diimpor di menu Akun Input Rapor.`
    );
  }

  async function handleCopySyncCode() {
    setActionError(null);
    setActionNotice(null);
    if (syncPacket.students.length === 0 && syncPacket.inputRaporEntries.length === 0) {
      setActionError(
        'Belum ada data siswa/rapor untuk disalin. Simpan minimal 1 siswa terlebih dahulu.'
      );
      return;
    }
    try {
      const code = encodePersonalSyncCode(syncPacket);
      await navigator.clipboard.writeText(code);
      setCopiedSyncCode(true);
      window.setTimeout(() => setCopiedSyncCode(false), 2500);
      setActionNotice(
        `Kode sinkron (${syncPacket.students.length} siswa) berhasil disalin. Kirim ke Admin (mis. via WhatsApp) untuk diimpor di menu Akun Input Rapor.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal menyalin kode otomatis. Gunakan tombol Unduh Paket (.json).'
      );
    }
  }

  const greetingName = getGreetingName(selectedStudent?.name || displayName, username);
  const cardDisplayName = selectedStudent?.name || displayName || username.toUpperCase();
  const cardSchoolName = selectedStudent?.namaSekolah || school.namaSekolah;
  const cardSchoolAddress =
    selectedStudent?.alamatSekolah ||
    school.alamatSekolah ||
    `Tahun Pelajaran ${currentTahunKey}`;
  const cardSemesterValue = currentTahunKey
    ? `${currentSemesterKey} · ${currentTahunKey}`
    : currentSemesterKey;
  const cardStatusLabel =
    getPersonalAccountStatusLabel(accountStatus) || (selectedStudent ? 'Siswa' : 'Operator');
  const cardStatusWithClass =
    accountStatus === 'walikelas' && waliClassName?.trim()
      ? `${cardStatusLabel} · ${waliClassName.trim()}`
      : cardStatusLabel;
  const cardSubLabel = selectedStudent ? cardSchoolName : email || `Akun @${username}`;
  const hasNisn = Boolean(selectedStudent?.nisn && selectedStudent.nisn.trim() && selectedStudent.nisn.trim() !== '-');
  const hasNis = Boolean(selectedStudent?.nis && selectedStudent.nis.trim() && selectedStudent.nis.trim() !== '-');
  const cardCodeLabel = selectedStudent
    ? hasNisn && hasNis
      ? 'NISN / NIS'
      : hasNisn
        ? 'NISN'
        : 'NIS'
    : 'USERNAME';
  const cardCodeValue = selectedStudent
    ? hasNisn && hasNis
      ? `${selectedStudent.nisn!.trim()} / ${selectedStudent.nis.trim()}`
      : hasNisn
        ? selectedStudent.nisn!.trim()
        : hasNis
          ? selectedStudent.nis.trim()
          : '-'
    : `@${username}`;
  const cardClassValue = selectedStudent
    ? selectedStudent.kelas || school.kelas || '-'
    : accountStatus === 'walikelas' && waliClassName?.trim()
      ? waliClassName.trim()
      : availableClasses.length === 1
        ? availableClasses[0]
        : selectedClass === 'ALL'
          ? 'Semua'
          : selectedClass;
  const quickMenuItems = [
    {
      id: 'rapor',
      label: 'Rapor',
      icon: Eye,
      onClick: () => setPortalTab('rapor'),
      active: portalTab === 'rapor',
    },
    {
      id: 'input',
      label: 'Input',
      icon: FilePlus2,
      onClick: () => setPortalTab('input'),
      active: portalTab === 'input',
    },
    ...(!hasOwnStudentRecord
      ? [
          {
            id: 'baru',
            label: 'Siswa Baru',
            icon: UserPlus,
            onClick: handleCreateNewStudent,
            active: false,
          },
        ]
      : []),
    {
      id: 'sinkron',
      label: syncingData ? 'Proses...' : 'Sinkron',
      icon: RefreshCw,
      onClick: () => void handleTriggerSync(),
      spin: syncingData,
      active: false,
    },
    {
      id: 'salin',
      label: copiedSyncCode ? 'Disalin' : 'Salin Kode',
      icon: copiedSyncCode ? Check : Copy,
      onClick: () => void handleCopySyncCode(),
      active: copiedSyncCode,
    },
    {
      id: 'unduh',
      label: 'Unduh JSON',
      icon: Download,
      onClick: handleDownloadSyncPacket,
      active: false,
    },
    {
      id: 'akun',
      label: 'Akun',
      icon: User,
      onClick: () => setPortalTab('akun'),
      active: portalTab === 'akun',
    },
  ];

  const desktopNavItems: { id: PortalTab; label: string; icon: typeof Home }[] = [
    { id: 'beranda', label: 'Beranda', icon: Home },
    { id: 'rapor', label: 'Rapor', icon: Eye },
    { id: 'input', label: 'Input Data', icon: FilePlus2 },
    { id: 'kirim', label: 'Sinkron', icon: Send },
    { id: 'akun', label: 'Akun', icon: User },
  ];

  return (
    <div className="min-h-screen bg-[#0B1220] text-slate-100 flex flex-col print:block print:min-h-0 print:bg-white print:text-slate-900">
      {/* Slide-out Navigation Drawer */}
      {drawerOpen && (
        <div className="no-print fixed inset-0 z-50 flex">
          <button
            type="button"
            aria-label="Tutup menu navigasi"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] bg-[#0F172A] border-r border-white/10 text-slate-100 flex flex-col shadow-2xl">
            <div className="p-4 bg-gradient-to-br from-[#0F4CD9] to-[#102E8A] flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <AppBrandLogo
                  appName={appName}
                  logoUrl={school.appLogoUrl}
                  logoPreset={school.appLogoPreset}
                  logoColor={school.appLogoColor}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{displayName}</p>
                  <p className="text-[11px] text-blue-100 truncate">{email || `@${username}`}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-white/90 hover:bg-white/15 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              <div className="space-y-1">
                <p className="px-3 text-[11px] font-semibold text-slate-400">Navigasi Utama</p>
                {desktopNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = portalTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setPortalTab(item.id);
                        setDrawerOpen(false);
                      }}
                      className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#1D4ED8] text-white'
                          : 'text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {onChangeSemester && availableSemesters.length > 1 && (
                <div className="pt-3 border-t border-white/10 space-y-2">
                  <p className="px-3 text-[11px] font-semibold text-slate-400">Semester Aktif</p>
                  <div className="flex flex-wrap gap-1.5 px-2">
                    {availableSemesters.map((sem) => {
                      const active = currentSemesterKey === sem;
                      return (
                        <button
                          key={sem}
                          type="button"
                          onClick={() => {
                            onChangeSemester(sem);
                            setDrawerOpen(false);
                          }}
                          aria-pressed={active}
                          className={`flex-1 min-w-[76px] min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-white text-blue-950 font-semibold'
                              : 'bg-white/10 text-slate-200 hover:bg-white/20'
                          }`}
                        >
                          Semester {sem}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-white/10 space-y-1">
                <p className="px-3 text-[11px] font-semibold text-slate-400">Aksi Cepat</p>
                {!hasOwnStudentRecord && (
                  <button
                    type="button"
                    onClick={handleCreateNewStudent}
                    className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm text-slate-200 hover:bg-white/10 transition-colors"
                  >
                    <UserPlus className="w-4 h-4 shrink-0 text-blue-300" />
                    <span>Input Siswa Baru</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    void handleCopySyncCode();
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm text-slate-200 hover:bg-white/10 transition-colors"
                >
                  <Copy className="w-4 h-4 shrink-0 text-blue-300" />
                  <span>Salin Kode Sinkron</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    handleDownloadSyncPacket();
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm text-slate-200 hover:bg-white/10 transition-colors"
                >
                  <Download className="w-4 h-4 shrink-0 text-blue-300" />
                  <span>Unduh Paket (.json)</span>
                </button>
              </div>
            </div>

            <div className="p-3 border-t border-white/10">
              <button
                type="button"
                onClick={onSignOut}
                className="w-full min-h-[46px] px-3 rounded-xl bg-red-500/15 border border-red-400/30 text-red-200 hover:bg-red-500/25 flex items-center justify-center gap-2 text-sm font-semibold transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Keluar
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Top Royal-Blue Curved Hero Header */}
      <header
        className={`no-print relative bg-gradient-to-b from-[#0D4BE1] via-[#1245CC] to-[#0B33A8] text-white ${
          portalTab === 'beranda' ? 'pb-20 sm:pb-24' : 'pb-5'
        } rounded-b-[28px] sm:rounded-b-[36px] shadow-xl`}
      >
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-3 sm:pt-4 space-y-4">
          {/* Top App Bar Row */}
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Buka menu navigasi"
                className="min-w-[44px] min-h-[44px] -ml-1 rounded-xl flex items-center justify-center text-white hover:bg-white/15 active:scale-95 transition shrink-0"
              >
                <Menu className="w-6 h-6" />
              </button>
              <div className="min-w-0 leading-tight">
                <p className="text-xs text-blue-100/95 truncate">
                  Assalamualaikum, {greetingName}
                </p>
                <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white truncate">
                  {portalTab === 'beranda'
                    ? `Portal ${appShortTitle}`
                    : portalTab === 'rapor'
                      ? 'Tampilan Rapor Jadi'
                      : portalTab === 'input'
                        ? 'Input & Edit Rapor'
                        : portalTab === 'kirim'
                          ? 'Sinkron & Kirim Data'
                          : 'Akun Personal'}
                </h1>
                {portalTab === 'beranda' && (
                  <p className="text-[11px] text-blue-100/85 truncate">{appSubtitle}</p>
                )}
              </div>
            </div>

            {/* Desktop Inline Navigation */}
            <nav
              aria-label="Navigasi desktop portal personal"
              className="hidden lg:flex items-center gap-1 p-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-xs"
            >
              {desktopNavItems.map((item) => {
                const Icon = item.icon;
                const active = portalTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPortalTab(item.id)}
                    className={`min-h-[38px] px-4 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-blue-950 shadow-xs'
                        : 'text-blue-50 hover:bg-white/15'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={syncingData}
                onClick={() => void handleTriggerSync()}
                aria-label="Sinkronkan data sekarang"
                title={onSyncNow ? 'Sinkronkan data' : 'Buka menu kirim data'}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 border border-white/15 hover:bg-white/20 flex items-center justify-center text-white transition active:scale-95 disabled:opacity-60"
              >
                <RefreshCw className={`w-5 h-5 ${syncingData ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={onSignOut}
                className="hidden sm:inline-flex min-h-[44px] px-3.5 rounded-xl bg-white/10 border border-white/15 hover:bg-red-500/80 hover:border-red-400 items-center gap-1.5 text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
              >
                <LogOut className="w-4 h-4" />
                Keluar
              </button>
            </div>
          </div>

          {/* Segmented Pill Switcher + Semester & Class Steppers Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPortalTab('beranda')}
                className={`min-h-[40px] px-4 sm:px-5 rounded-full text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  portalTab === 'beranda'
                    ? 'bg-white text-[#0B33A8] shadow-md'
                    : 'text-blue-100 hover:bg-white/15'
                }`}
              >
                Identitas
              </button>
              <button
                type="button"
                onClick={() => setPortalTab('rapor')}
                className={`min-h-[40px] px-3.5 sm:px-4 rounded-full text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  portalTab === 'rapor'
                    ? 'bg-white text-[#0B33A8] shadow-md'
                    : 'text-blue-100 hover:bg-white/15'
                }`}
              >
                Rapor
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              {onChangeSemester && availableSemesters.length > 1 && (
                <div
                  role="group"
                  aria-label="Pilih semester aktif"
                  className="inline-flex items-center p-0.5 sm:p-1 rounded-full bg-[#1E4FD6]/85 border border-white/20 shadow-inner shrink-0"
                >
                  {availableSemesters.map((sem) => {
                    const active = currentSemesterKey === sem;
                    return (
                      <button
                        key={sem}
                        type="button"
                        onClick={() => onChangeSemester(sem)}
                        aria-pressed={active}
                        className={`min-h-[34px] px-2.5 sm:px-3 rounded-full text-[11px] sm:text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-white text-[#0B33A8] shadow-sm'
                            : 'text-blue-100 hover:bg-white/15'
                        }`}
                      >
                        Sem {sem}
                      </button>
                    );
                  })}
                </div>
              )}

            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        className={`flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 pb-24 lg:pb-10 print:p-0 print:max-w-none print:space-y-0 ${
          portalTab === 'beranda' ? '-mt-14 sm:-mt-16 space-y-5' : 'pt-4 sm:pt-6 space-y-4'
        }`}
      >
        {/* Status Toast / Feedback */}
        {actionNotice && (
          <div className="no-print bg-emerald-950/90 border border-emerald-400/40 text-emerald-100 rounded-xl px-4 py-3 text-xs font-medium flex items-start justify-between gap-3 shadow-lg">
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              aria-label="Tutup pemberitahuan"
              className="text-emerald-200 hover:text-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {actionError && (
          <div className="no-print bg-red-950/90 border border-red-400/40 text-red-100 rounded-xl px-4 py-3 text-xs font-medium flex items-start justify-between gap-3 shadow-lg">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Tutup pesan error"
              className="text-red-200 hover:text-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: BERANDA (Faithful to Uploaded Screenshot Layout) */}
        {portalTab === 'beranda' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Floating Royal-Navy Student / Account ID Card */}
            <div className="order-1 lg:order-1 lg:col-span-6 min-w-0 relative z-10 rounded-2xl overflow-hidden border border-white/15 shadow-2xl shadow-black/40 bg-gradient-to-br from-[#0F2B70] via-[#13388F] to-[#0B1E4F] flex flex-col">
              {/* Top Card Brand Row */}
              <div className="px-4 sm:px-5 pt-3.5 pb-2.5 flex items-center justify-between gap-2.5 border-b border-white/10">
                <div className="flex items-center gap-3 min-w-0">
                  <AppBrandLogo
                    appName={appName}
                    logoUrl={school.appLogoUrl}
                    logoPreset={school.appLogoPreset}
                    logoColor={school.appLogoColor}
                    size="md"
                  />
                  <span className="text-[11px] font-semibold text-blue-100 truncate">
                    {cardSchoolName}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-white/10 border border-white/15 text-[10px] font-bold tracking-wide text-amber-300 whitespace-nowrap shrink-0">
                  {appShortTitle}
                </span>
              </div>

              {/* Card Identity Body */}
              <div className="px-4 sm:px-5 py-4 flex items-center gap-3.5 sm:gap-4 flex-1">
                <div className="relative w-[82px] h-[96px] sm:w-[96px] sm:h-[112px] rounded-xl bg-white text-[#0B33A8] flex flex-col items-center justify-center shadow-inner shrink-0 border-2 border-white/90">
                  <span className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-none">
                    {getInitials(cardDisplayName)}
                  </span>
                  <span className="mt-1.5 px-1 text-center text-[8.5px] font-bold tracking-wider leading-tight text-slate-600 uppercase">
                    {cardStatusLabel}
                  </span>
                  <div className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-lg bg-[#0D4BE1] text-white flex items-center justify-center shadow-md border border-white">
                    <GraduationCap className="w-3.5 h-3.5" />
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-extrabold text-white leading-snug line-clamp-2">
                      {cardDisplayName}
                    </h2>
                    <p className="text-[11px] font-medium text-blue-200 truncate">
                      {cardSubLabel}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-0.5">
                    <div className="min-w-0">
                      <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/80">
                        {cardCodeLabel}
                      </p>
                      <p className="text-xs font-bold text-white tabular-nums truncate">
                        {cardCodeValue}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/80">
                        KELAS
                      </p>
                      <p className="text-xs font-bold text-white tabular-nums truncate">
                        {cardClassValue}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/80">
                        SEMESTER
                      </p>
                      {onChangeSemester && availableSemesters.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => {
                            const idx = Math.max(0, availableSemesters.indexOf(currentSemesterKey));
                            const nextSem = availableSemesters[(idx + 1) % availableSemesters.length];
                            onChangeSemester(nextSem);
                          }}
                          title="Klik untuk ganti semester aktif"
                          className="group -mx-1.5 -my-0.5 px-1.5 py-0.5 rounded-lg inline-flex items-center gap-1 max-w-full hover:bg-white/15 active:scale-[0.98] transition cursor-pointer"
                        >
                          <span className="text-xs font-bold text-white tabular-nums truncate">
                            {cardSemesterValue}
                          </span>
                          <ChevronDown className="w-3.5 h-3.5 text-amber-300 shrink-0 transition-transform group-hover:translate-y-0.5" />
                        </button>
                      ) : (
                        <p className="text-xs font-bold text-white tabular-nums truncate">
                          {cardSemesterValue}
                        </p>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/80">
                        TERCATAT
                      </p>
                      <p className="text-xs font-bold text-amber-300 tabular-nums truncate">
                        {myOwnStudents.length} Siswa
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Light White Footer Strip (Matches Uploaded Card Footer) */}
              <div className="bg-white text-slate-900 px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {cardSchoolName}
                  </p>
                  <p className="text-[10px] text-slate-600 truncate">
                    {cardSchoolAddress}
                  </p>
                </div>
                <div className="w-8 h-8 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center text-[#0D4BE1] shrink-0">
                  <GraduationCap className="w-4 h-4" />
                </div>
              </div>
            </div>

            {/* Welcome / Sync Banner Card (Below Semua Menu on Mobile, Beside ID Card on Desktop) */}
            <div className="order-3 lg:order-2 lg:col-span-6 min-w-0 rounded-2xl bg-gradient-to-br from-white via-[#F4F8FF] to-[#E5EFFF] text-slate-900 border border-blue-200/80 shadow-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0B33A8]">
                    <Shield className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {!email
                        ? 'Mode Username Login (Tanpa Google)'
                        : 'Terhubung Akun Google'}
                    </span>
                  </div>
                  <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#0B33A8] leading-tight">
                    Siap Kelola &amp; Pratinjau Rapor
                  </h2>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-semibold tabular-nums">
                      {myFilledStudents.length} siswa
                    </span>{' '}
                    sudah Anda isi dan siap dipratinjau (Halaman 1–3). Klik <strong>Sinkron</strong>{' '}
                    agar data akun personal tersimpan permanen ke database.
                  </p>
                </div>

                {/* Crisp Inline Vector Emblem (Zero external image URLs) */}
                <svg
                  viewBox="0 0 88 88"
                  aria-hidden="true"
                  className="w-[72px] h-[72px] sm:w-[84px] sm:h-[84px] shrink-0"
                >
                  <rect x="6" y="10" width="76" height="68" rx="18" fill="#DCE8FF" />
                  <rect
                    x="20"
                    y="20"
                    width="38"
                    height="48"
                    rx="6"
                    fill="#FFFFFF"
                    stroke="#1D4ED8"
                    strokeWidth="2.5"
                  />
                  <path
                    d="M28 33H50M28 42H46M28 51H42"
                    stroke="#1E40AF"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <circle cx="58" cy="56" r="14" fill="#0D4BE1" stroke="#FFFFFF" strokeWidth="3" />
                  <path
                    d="M52 56L56 60L64 52"
                    stroke="#FFFFFF"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                </svg>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onSyncNow && (
                  <button
                    type="button"
                    disabled={syncingData}
                    onClick={() => void handleTriggerSync()}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw className={`w-4 h-4 ${syncingData ? 'animate-spin' : ''}`} />
                    {syncingData ? 'Menarik & Menyimpan...' : 'Sinkronkan ke Database'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopySyncCode()}
                  className="flex-1 min-w-[130px] min-h-[42px] px-3 rounded-xl bg-white border border-blue-200 text-slate-900 hover:bg-blue-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                >
                  {copiedSyncCode ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Kode Disalin
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-[#0D4BE1]" />
                      Salin Kode Sinkron
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSyncPacket}
                  className="flex-1 min-w-[130px] min-h-[42px] px-3 rounded-xl bg-[#0D4BE1] hover:bg-[#0B33A8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  Unduh Paket (.json)
                </button>
              </div>
            </div>

            {/* Semua Menu Horizontal Icon Dock (Sits directly under ID card on Mobile) */}
            <section className="order-2 lg:order-3 lg:col-span-12 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <LayoutGrid className="w-4 h-4 text-blue-300 shrink-0" />
                  <h2 className="font-display text-base font-bold text-white truncate">
                    Semua Menu
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => scrollQuickMenu(-1)}
                    aria-label="Geser menu ke kiri"
                    className="w-9 h-9 rounded-full bg-white/10 border border-white/15 hover:bg-white/20 flex items-center justify-center text-white transition"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollQuickMenu(1)}
                    aria-label="Geser menu ke kanan"
                    className="w-9 h-9 rounded-full bg-white/10 border border-white/15 hover:bg-white/20 flex items-center justify-center text-white transition"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-[#131C2E] border border-white/10 p-2 sm:p-3 shadow-lg">
                <div
                  ref={menuScrollRef}
                  className="flex items-stretch gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 lg:grid lg:grid-cols-8 lg:overflow-visible"
                >
                  {quickMenuItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={item.onClick}
                        className={`min-w-[68px] sm:min-w-[82px] lg:min-w-0 min-h-[72px] px-1.5 py-2 rounded-xl flex flex-col items-center justify-center gap-1.5 transition active:scale-95 shrink-0 ${
                          item.active
                            ? 'bg-[#1D4ED8]/30 border border-blue-400/50 text-white'
                            : 'hover:bg-white/10 border border-transparent text-slate-200'
                        }`}
                      >
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                            item.active
                              ? 'bg-[#1D4ED8] text-white'
                              : 'bg-white/10 text-blue-200'
                          }`}
                        >
                          <Icon className={`w-4 h-4 ${item.spin ? 'animate-spin' : ''}`} />
                        </span>
                        <span className="text-[11px] font-medium leading-tight text-center whitespace-nowrap">
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Daftar Siswa Cepat (Real Actionable Rows) */}
            <section className="order-4 lg:order-4 lg:col-span-12 rounded-2xl bg-[#131C2E] border border-white/10 overflow-hidden shadow-lg">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white truncate">
                    Daftar Siswa {selectedClass === 'ALL' ? '' : `Kelas ${selectedClass}`}
                  </h3>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {classStudents.length} siswa ditampilkan
                  </p>
                </div>
                {!hasOwnStudentRecord && (
                  <button
                    type="button"
                    onClick={handleCreateNewStudent}
                    className="min-h-[40px] px-3 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Siswa Baru
                  </button>
                )}
              </div>

              {classStudents.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-sm font-medium text-slate-200">
                    Belum ada siswa di filter kelas ini.
                  </p>
                  <button
                    type="button"
                    onClick={handleCreateNewStudent}
                    className="min-h-[44px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <UserPlus className="w-4 h-4" />
                    Tambah Data Siswa
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-white/10">
                  {classStudents.slice(0, 8).map((st) => {
                    const isFocused = selectedStudent?.id === st.id;
                    const filledCount = countFilledSubjects(st);
                    return (
                      <div
                        key={st.id}
                        className={`px-4 py-3 flex items-center justify-between gap-3 transition ${
                          isFocused ? 'bg-blue-500/15' : 'hover:bg-white/5'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedStudentId(st.id)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left"
                        >
                          <span
                            className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 ${
                              isFocused
                                ? 'bg-[#1D4ED8] text-white'
                                : 'bg-white/10 text-blue-200'
                            }`}
                          >
                            {getInitials(st.name)}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-white truncate">
                              {st.name}
                            </span>
                            <span className="block text-[11px] text-slate-400 tabular-nums truncate">
                              {st.kelas || school.kelas} · NIS {st.nis || '-'} · {filledCount} mapel
                            </span>
                          </span>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditStudent(st.id)}
                            aria-label={`Edit ${st.name}`}
                            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-slate-100 flex items-center justify-center transition"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              myFilledIds.has(st.id)
                                ? handleOpenStudentRapor(st.id)
                                : handleEditStudent(st.id)
                            }
                            className="min-h-[40px] px-3 rounded-xl bg-white/15 hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap"
                          >
                            {myFilledIds.has(st.id) ? (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                Pratinjau
                              </>
                            ) : (
                              <>
                                <Pencil className="w-3.5 h-3.5" />
                                Isi Data
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {myFilledStudents.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrintScope('all');
                        setPortalTab('rapor');
                      }}
                      className="w-full min-h-[46px] px-4 text-xs font-semibold text-blue-300 hover:bg-white/5 transition"
                    >
                      Lihat pratinjau {myFilledStudents.length} hasil isian rapor Anda
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: PRATINJAU HASIL ISIAN RAPOR (Hanya yang diisi oleh akun personal ini, tanpa tombol cetak) */}
        {portalTab === 'rapor' &&
          (myFilledStudents.length === 0 ? (
            <div className="bg-white text-slate-900 border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-3 shadow-xl">
              <p className="text-sm font-semibold text-slate-800">
                Belum ada hasil isian rapor untuk Semester {currentSemesterKey}
                {currentTahunKey ? ` · ${currentTahunKey}` : ''}.
              </p>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Halaman ini hanya menampilkan pratinjau hasil rapor siswa sesuai semester dan tahun
                ajaran yang Anda pilih. Silakan input nilai rapor terlebih dahulu atau periksa
                semester aktif.
              </p>
              <button
                type="button"
                onClick={hasOwnStudentRecord ? () => handleEditStudent(myOwnStudents[0]?.id) : handleCreateNewStudent}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0D4BE1] rounded-xl hover:bg-[#0B33A8]"
              >
                {hasOwnStudentRecord ? (
                  <>
                    <Pencil className="w-4 h-4" />
                    Isi / Edit Data Rapor
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    Input Data Rapor
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="no-print bg-white text-slate-900 border border-slate-200 rounded-2xl p-4 space-y-4 shadow-xl">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900">
                        Pratinjau Hasil Isian Rapor Anda
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {myFilledStudents.length} siswa tercatat dari akun @{username}
                      </p>
                    </div>

                    {previewTargetStudents.length > 1 && (
                      <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setPrintScope('single')}
                          className={`min-h-[36px] px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                            printScope === 'single'
                              ? 'bg-white text-slate-900 shadow-xs font-semibold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Satu Siswa
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintScope('all')}
                          className={`min-h-[36px] px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                            printScope === 'all'
                              ? 'bg-white text-slate-900 shadow-xs font-semibold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Semua Isian ({previewTargetStudents.length})
                        </button>
                      </div>
                    )}

                    {printScope === 'single' && selectedPreviewStudent && (
                      <select
                        value={selectedPreviewStudent.id}
                        onChange={(e) => setSelectedStudentId(e.target.value)}
                        aria-label="Pilih Siswa Hasil Isian"
                        className="min-h-[42px] px-3 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-700 min-w-[200px] max-w-full"
                      >
                        {previewTargetStudents.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.kelas} · {s.nis})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedPreviewStudent && (
                      <button
                        type="button"
                        onClick={() => handleEditStudent(selectedPreviewStudent.id)}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5 text-blue-800" />
                        Edit Isian
                      </button>
                    )}

                    {!hasOwnStudentRecord && (
                      <button
                        type="button"
                        onClick={handleCreateNewStudent}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 text-xs font-semibold text-white bg-[#0D4BE1] rounded-xl hover:bg-[#0B33A8] transition-colors whitespace-nowrap shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Siswa Baru
                      </button>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-x-5 gap-y-2.5 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localPrintOptions.showQrSignatures}
                      onChange={(e) =>
                        updateLocalPrintOptions((prev) => ({
                          ...prev,
                          showQrSignatures: e.target.checked,
                        }))
                      }
                      className="accent-blue-800 rounded w-4 h-4"
                    />
                    QR Code tanda tangan
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localPrintOptions.showParentSignLine}
                      onChange={(e) =>
                        updateLocalPrintOptions((prev) => ({
                          ...prev,
                          showParentSignLine: e.target.checked,
                        }))
                      }
                      className="accent-blue-800 rounded w-4 h-4"
                    />
                    Garis Orang Tua/Wali
                  </label>

                  <div className="inline-flex items-center gap-2">
                    <span className="text-slate-600">Kertas:</span>
                    <select
                      value={localPrintOptions.paperSize}
                      onChange={(e) =>
                        updateLocalPrintOptions((prev) => ({
                          ...prev,
                          paperSize: e.target.value as 'A4' | 'F4',
                        }))
                      }
                      className="min-h-[36px] px-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-700"
                    >
                      <option value="A4">A4 (210 × 297 mm)</option>
                      <option value="F4">F4 / Folio (215 × 330 mm)</option>
                    </select>
                  </div>

                  <div className="inline-flex items-center gap-1.5">
                    <Type className="w-3.5 h-3.5 text-slate-600" />
                    <span className="text-slate-600">Huruf:</span>
                    <div className="inline-flex items-center border border-slate-300 rounded-lg bg-white overflow-hidden">
                      <button
                        type="button"
                        onClick={() => handleChangeFontSize(currentFontSize - 0.5)}
                        disabled={currentFontSize <= REPORT_FONT_SIZE_OPTIONS[0]}
                        aria-label="Perkecil ukuran huruf"
                        className="min-w-[32px] min-h-[34px] flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <select
                        value={currentFontSize}
                        onChange={(e) => handleChangeFontSize(Number(e.target.value))}
                        aria-label="Ukuran Huruf Rapor"
                        className="min-h-[34px] px-2 text-xs font-medium text-slate-900 bg-white border-x border-slate-300 focus:outline-none"
                      >
                        {REPORT_FONT_SIZE_OPTIONS.map((size) => (
                          <option key={size} value={size}>
                            {size} pt{size === DEFAULT_REPORT_FONT_SIZE ? ' (Standar)' : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleChangeFontSize(currentFontSize + 0.5)}
                        disabled={
                          currentFontSize >=
                          REPORT_FONT_SIZE_OPTIONS[REPORT_FONT_SIZE_OPTIONS.length - 1]
                        }
                        aria-label="Perbesar ukuran huruf"
                        className="min-w-[32px] min-h-[34px] flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-2">
                    <span className="text-slate-600">Mulai Hal:</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={startPageNo}
                      onChange={(e) =>
                        setStartPageNo(
                          Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1)))
                        )
                      }
                      className="w-16 min-h-[36px] px-2 text-xs font-mono-num border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-slate-200/85 p-3 sm:p-6 rounded-2xl overflow-x-auto space-y-6 sm:space-y-8">
                {sheetsToRender.map((student) => {
                  const stClass = (student.kelas || school.kelas || '').trim();
                  const matchedWali = resolveWaliAccountForClass(
                    waliKelasAccounts,
                    stClass,
                    student.tahunPelajaran || school.tahunPelajaran
                  );
                  const effectiveSchool = matchedWali
                    ? {
                        ...school,
                        waliKelasNama: matchedWali.fullName || school.waliKelasNama,
                        waliKelasNip: matchedWali.nip || school.waliKelasNip,
                      }
                    : school;

                  return (
                    <PrintableFinalReportSheet
                      key={student.id}
                      student={student}
                      school={effectiveSchool}
                      subjects={effectiveSubjects}
                      printOptions={localPrintOptions}
                      startPageNumber={startPageNo}
                    />
                  );
                })}
              </div>
            </div>
          ))}

        {/* TAB 3: INPUT & EDIT DATA RAPOR */}
        {portalTab === 'input' && (
          <div className="bg-white text-slate-900 rounded-2xl p-2 sm:p-4 shadow-xl border border-slate-200 print:bg-white print:p-0 print:rounded-none print:border-0 print:shadow-none">
            <FinalReportInputView
              students={myOwnStudents}
              subjects={effectiveSubjects}
              school={school}
              selectedClass={myOwnStudents.length <= 1 ? 'ALL' : selectedClass}
              availableClasses={availableClasses}
              waliKelasAccounts={waliKelasAccounts}
              onSelectClass={setSelectedClass}
              lockIdentityFields
              lockNewStudentMode={hasOwnStudentRecord}
              lockedDefaultName={displayName || username}
              onCreateStudentReport={async (studentData) => {
                const created = await onCreateStudentReport(studentData);
                savePersonalLocalBackup(
                  { id: accountId || `irap_${username}`, username, fullName: displayName },
                  created,
                  effectiveSubjects
                );
                setSessionTouchedStudentIds((prev) =>
                  prev.includes(created.id) ? prev : [...prev, created.id]
                );
                setSyncPacketTick((t) => t + 1);
                setSelectedStudentId(created.id);
                return created;
              }}
              onSaveExistingStudent={async (updated) => {
                await onSaveExistingStudent(updated);
                savePersonalLocalBackup(
                  { id: accountId || `irap_${username}`, username, fullName: displayName },
                  updated,
                  effectiveSubjects
                );
                setSessionTouchedStudentIds((prev) =>
                  prev.includes(updated.id) ? prev : [...prev, updated.id]
                );
                setSyncPacketTick((t) => t + 1);
                setSelectedStudentId(updated.id);
              }}
              externalTarget={inputExternalTarget}
              printActionLabel="Simpan & Pratinjau Rapor"
              onPrintFinalReport={(savedStudentId) => {
                setSessionTouchedStudentIds((prev) =>
                  prev.includes(savedStudentId) ? prev : [...prev, savedStudentId]
                );
                setSelectedStudentId(savedStudentId);
                setPrintScope('single');
                setPortalTab('rapor');
              }}
            />
          </div>
        )}

        {/* TAB 4: SINKRON & KIRIM PAKET */}
        {portalTab === 'kirim' && (
          <div className="no-print space-y-4">
            <div className="rounded-2xl bg-gradient-to-br from-white via-[#F4F8FF] to-[#E5EFFF] text-slate-900 p-5 border border-blue-200 shadow-xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#0B33A8]">
                    {!email
                      ? 'Mode Username Login (Tanpa Google)'
                      : 'Cadangan & Sinkron Akun Google'}
                  </p>
                  <h2 className="font-display text-lg font-extrabold text-slate-900">
                    Kirim Data Rapor ke Admin
                  </h2>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {!email
                      ? 'Akun ini masuk dengan username tanpa login Google. Salin Kode Sinkron (kirim via WhatsApp) atau unduh file Paket (.json) untuk diimpor Admin.'
                      : 'Sinkronkan langsung ke database utama, atau kirim file paket/kode sinkron sebagai cadangan ke Admin.'}
                  </p>
                </div>
                <span className="px-3 py-1.5 rounded-xl bg-blue-100 text-[#0B33A8] text-xs font-bold tabular-nums whitespace-nowrap shrink-0">
                  {syncPacket.students.length} siswa
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {onSyncNow && (
                  <button
                    type="button"
                    disabled={syncingData}
                    onClick={() => void handleTriggerSync()}
                    className="min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 transition"
                  >
                    <RefreshCw className={`w-4 h-4 ${syncingData ? 'animate-spin' : ''}`} />
                    {syncingData ? 'Menyinkronkan...' : 'Sinkronkan Data'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopySyncCode()}
                  className="min-h-[46px] px-4 rounded-xl bg-white border border-blue-200 hover:bg-blue-50 text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-2 transition"
                >
                  {copiedSyncCode ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      Kode Disalin
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-[#0D4BE1]" />
                      Salin Kode Sinkron
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadSyncPacket}
                  className="min-h-[46px] px-4 rounded-xl bg-[#0D4BE1] hover:bg-[#0B33A8] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition"
                >
                  <Download className="w-4 h-4" />
                  Unduh Paket (.json)
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#131C2E] border border-white/10 overflow-hidden shadow-lg">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">Riwayat Entri Akun Ini</h3>
                <span className="text-xs text-blue-300 tabular-nums font-semibold">
                  {myAccountEntries.length} entri
                </span>
              </div>

              {myAccountEntries.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Belum ada entri riwayat yang tersinkron di server untuk akun @{username}. Data
                  siswa lokal tetap bisa dikirim lewat tombol Salin Kode atau Unduh Paket di atas.
                </div>
              ) : (
                <div className="divide-y divide-white/10">
                  {myAccountEntries.slice(0, 20).map((entry) => (
                    <div
                      key={entry.id}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {entry.studentName}
                        </p>
                        <p className="text-[11px] text-slate-400 tabular-nums truncate">
                          {entry.kelas || '-'} · {entry.filledSubjectsCount} mapel terisi
                          {typeof entry.averageFinalScore === 'number'
                            ? ` · Rata-rata ${entry.averageFinalScore.toFixed(1)}`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenStudentRapor(entry.studentId)}
                        className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-[#1D4ED8] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition"
                      >
                        Lihat
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: AKUN PERSONAL */}
        {portalTab === 'akun' && (
          <div className="no-print max-w-xl mx-auto space-y-4">
            <div className="rounded-2xl bg-gradient-to-br from-[#0F2B70] via-[#13388F] to-[#0B1E4F] border border-white/15 p-5 shadow-2xl space-y-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-2xl bg-white text-[#0B33A8] flex items-center justify-center font-display text-2xl font-extrabold shrink-0">
                  {getInitials(displayName)}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-white truncate">
                    {cardDisplayName}
                  </h2>
                  <p className="text-xs text-blue-200 truncate">
                    {email || `@${username} · Username Login`}
                  </p>
                  <p className="text-[11px] text-amber-300 font-semibold mt-0.5 truncate">
                    {cardSchoolName}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/15 text-xs">
                <div>
                  <p className="text-blue-200/80 text-[11px]">Siswa Tercatat</p>
                  <p className="text-base font-bold text-white tabular-nums">
                    {myOwnStudents.length}
                  </p>
                </div>
                <div>
                  <p className="text-blue-200/80 text-[11px]">Kelas Aktif</p>
                  <p className="text-base font-bold text-white tabular-nums">
                    {cardClassValue}
                  </p>
                </div>
                <div>
                  <p className="text-blue-200/80 text-[11px]">Semester</p>
                  <p className="font-semibold text-white">
                    {cardSemesterValue}
                  </p>
                </div>
                <div>
                  <p className="text-blue-200/80 text-[11px]">Status Akun</p>
                  <p className="font-semibold text-amber-300">
                    {cardStatusWithClass}
                  </p>
                </div>
                <div>
                  <p className="text-blue-200/80 text-[11px]">Metode Masuk</p>
                  <p className="font-semibold text-white">
                    {email ? 'Akun Google' : 'Username'}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#131C2E] border border-white/10 p-4 space-y-2.5">
              <button
                type="button"
                onClick={() => setPortalTab('kirim')}
                className="w-full min-h-[48px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold flex items-center justify-between transition"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Send className="w-4 h-4 text-blue-300" />
                  Sinkron &amp; Kirim Paket Data
                </span>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={onSignOut}
                className="w-full min-h-[48px] px-4 rounded-xl bg-red-500/15 border border-red-400/30 hover:bg-red-500/25 text-red-200 text-sm font-semibold flex items-center justify-center gap-2 transition"
              >
                <LogOut className="w-4 h-4" />
                Keluar dari Akun
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Fixed Mobile Bottom Navigation Bar with Raised Center Blue CTA (Matches Screenshot) */}
      <nav
        aria-label="Navigasi bawah aplikasi"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#0F172A]/95 backdrop-blur-md border-t border-white/10 shadow-[0_-10px_28px_rgba(0,0,0,0.45)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 items-end h-[64px] max-w-lg mx-auto px-1">
          <button
            type="button"
            onClick={() => setPortalTab('beranda')}
            className={`min-h-[54px] flex flex-col items-center justify-center gap-1 transition ${
              portalTab === 'beranda' ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px] font-semibold whitespace-nowrap">Home</span>
          </button>

          <button
            type="button"
            onClick={() => setPortalTab('rapor')}
            className={`min-h-[54px] flex flex-col items-center justify-center gap-1 transition ${
              portalTab === 'rapor' ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="w-5 h-5" />
            <span className="text-[10px] font-semibold whitespace-nowrap">Rapor</span>
          </button>

          <div className="flex flex-col items-center justify-end pb-1">
            <button
              type="button"
              onClick={() => setPortalTab('input')}
              aria-label="Input dan Edit Data Rapor"
              className={`-mt-7 w-14 h-14 rounded-full bg-gradient-to-b from-[#3B82F6] via-[#2563EB] to-[#1D4ED8] text-white flex items-center justify-center shadow-lg shadow-blue-900/70 ring-4 ring-[#0B1220] active:scale-95 transition ${
                portalTab === 'input' ? 'brightness-110' : ''
              }`}
            >
              <FilePlus2 className="w-6 h-6" />
            </button>
            <span
              className={`mt-1 text-[10px] font-bold whitespace-nowrap ${
                portalTab === 'input' ? 'text-blue-300' : 'text-slate-300'
              }`}
            >
              Input
            </span>
          </div>

          <button
            type="button"
            onClick={() => setPortalTab('kirim')}
            className={`min-h-[54px] flex flex-col items-center justify-center gap-1 transition ${
              portalTab === 'kirim' ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Send className="w-5 h-5" />
            <span className="text-[10px] font-semibold whitespace-nowrap">Sinkron</span>
          </button>

          <button
            type="button"
            onClick={() => setPortalTab('akun')}
            className={`min-h-[54px] flex flex-col items-center justify-center gap-1 transition ${
              portalTab === 'akun' ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] font-semibold whitespace-nowrap">Akun</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
