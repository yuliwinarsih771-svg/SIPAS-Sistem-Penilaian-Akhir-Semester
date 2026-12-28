import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Save,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  ProvisionedWaliCredential,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';
import {
  calculateStudentOverallWithKkm,
  computePerClassRankMap,
  computeRankedClassList,
  formatScore,
  suggestWaliKelasNote,
} from '../utils/calculations';
import {
  isExactWaliAccountForYear,
  normalizeTahunPelajaran,
  resolveWaliAccountForClass,
} from '../utils/semesterFilter';

export interface SaveWaliAccountInput {
  tahunPelajaran?: string;
  username: string;
  waliEmail?: string;
  fullName: string;
  nip: string;
  newPassword?: string;
}

interface WaliKelasAccountsViewProps {
  accounts: WaliKelasAccount[];
  availableClasses: string[];
  availableTahunPelajaran?: string[];
  students: Student[];
  subjects?: Subject[];
  school: SchoolConfig;
  isCloudMode?: boolean;
  onChangeTahunPelajaran?: (nextYear: string) => void;
  onSaveWaliAccount: (className: string, payload: SaveWaliAccountInput) => Promise<void>;
  onSaveAllWaliAccounts: (
    items: Array<SaveWaliAccountInput & { className: string }>
  ) => Promise<void>;
  onBulkProvision: (payload: {
    mode: 'random' | 'uniform';
    password?: string;
    overwriteExisting: boolean;
    tahunPelajaran?: string;
  }) => Promise<ProvisionedWaliCredential[]>;
  onUpdateStudent?: (updated: Student) => void;
  onSaveStudentNow?: (updated: Student) => Promise<void>;
}

interface DraftWaliAccount {
  fullName: string;
  username: string;
  waliEmail: string;
  nip: string;
  newPassword: string;
}

function sanitizeCsvCell(value: string): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function defaultUsernameForClass(className: string): string {
  const slug = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `wali_${slug || 'kelas'}`;
}

export function WaliKelasAccountsView({
  accounts,
  availableClasses,
  availableTahunPelajaran = [],
  students,
  subjects = [],
  school,
  isCloudMode = false,
  onChangeTahunPelajaran,
  onSaveWaliAccount,
  onSaveAllWaliAccounts,
  onBulkProvision,
  onUpdateStudent,
  onSaveStudentNow,
}: WaliKelasAccountsViewProps) {
  const selectedTahun = useMemo(
    () => normalizeTahunPelajaran(school.tahunPelajaran) || '2025/2026',
    [school.tahunPelajaran]
  );

  const yearOptions = useMemo(() => {
    const set = new Set<string>(['2026/2027', '2025/2026', '2024/2025']);
    for (const yr of availableTahunPelajaran) {
      const n = normalizeTahunPelajaran(yr);
      if (n) set.add(n);
    }
    if (selectedTahun) set.add(selectedTahun);
    for (const acc of accounts) {
      const n = normalizeTahunPelajaran(acc.tahunPelajaran);
      if (n) set.add(n);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [availableTahunPelajaran, selectedTahun, accounts]);

  const persistedExactClassSet = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      if (normalizeTahunPelajaran(acc.tahunPelajaran) === selectedTahun) {
        set.add(acc.className.trim().toLowerCase());
      }
    }
    return set;
  }, [accounts, selectedTahun]);

  const inheritedLegacyClassSet = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      const key = acc.className.trim().toLowerCase();
      if (!normalizeTahunPelajaran(acc.tahunPelajaran) && !persistedExactClassSet.has(key)) {
        set.add(key);
      }
    }
    return set;
  }, [accounts, persistedExactClassSet]);

  const persistedClassSet = persistedExactClassSet;

  const normalizedRows = useMemo<WaliKelasAccount[]>(() => {
    const yearSlug = selectedTahun.replace(/[^a-z0-9]/g, '');
    return availableClasses.map((cls) => {
      const existing = resolveWaliAccountForClass(accounts, cls, selectedTahun);
      if (existing) {
        const isExact = isExactWaliAccountForYear(existing, cls, selectedTahun);
        if (isExact) return existing;
        // Legacy blank-year fallback: preview values for selectedTahun without mutating other years
        return {
          ...existing,
          id: `wali_${cls.toLowerCase().replace(/[^a-z0-9]/g, '') || 'kelas'}${yearSlug ? `_${yearSlug}` : ''}`,
          tahunPelajaran: selectedTahun,
        };
      }

      const isDefaultClass = cls.toLowerCase() === (school.kelas || '').trim().toLowerCase();
      return {
        id: `wali_${cls.toLowerCase().replace(/[^a-z0-9]/g, '') || 'kelas'}${yearSlug ? `_${yearSlug}` : ''}`,
        className: cls,
        tahunPelajaran: selectedTahun,
        username: defaultUsernameForClass(cls),
        waliEmail: '',
        fullName: isDefaultClass ? school.waliKelasNama : `Wali Kelas ${cls}`,
        nip: isDefaultClass ? school.waliKelasNip : '',
        hasPassword: false,
      };
    });
  }, [accounts, availableClasses, school.kelas, school.waliKelasNama, school.waliKelasNip, selectedTahun]);

  const [drafts, setDrafts] = useState<Record<string, DraftWaliAccount>>({});
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});
  const [savingClass, setSavingClass] = useState<string | null>(null);
  const [savedClass, setSavedClass] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const [activeSubTab, setActiveSubTab] = useState<'akun' | 'peringkat' | 'catatan'>('akun');
  const [noteClassFilter, setNoteClassFilter] = useState<string>(() => availableClasses[0] ?? 'ALL');
  const [rankClassFilter, setRankClassFilter] = useState<string>(() => availableClasses[0] ?? '');
  const [selectedRankStudentId, setSelectedRankStudentId] = useState<string>('');
  const [noteSortMode, setNoteSortMode] = useState<'rank' | 'name'>('rank');
  const [noteNotice, setNoteNotice] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const [savingAllNotes, setSavingAllNotes] = useState(false);
  const noteNoticeTimerRef = useRef<number | null>(null);

  const [bulkMode, setBulkMode] = useState<'random' | 'uniform'>('random');
  const [uniformPassword, setUniformPassword] = useState('');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [generatedList, setGeneratedList] = useState<ProvisionedWaliCredential[]>([]);
  const [copiedCreds, setCopiedCreds] = useState(false);

  useEffect(() => {
    if (
      noteClassFilter !== 'ALL' &&
      availableClasses.length > 0 &&
      !availableClasses.includes(noteClassFilter)
    ) {
      setNoteClassFilter(availableClasses[0]);
    }
    if (
      availableClasses.length > 0 &&
      (!rankClassFilter || !availableClasses.includes(rankClassFilter))
    ) {
      setRankClassFilter(availableClasses[0]);
    }
  }, [availableClasses, noteClassFilter, rankClassFilter]);

  const lastDraftYearRef = useRef(selectedTahun);
  useEffect(() => {
    const yearChanged = lastDraftYearRef.current !== selectedTahun;
    lastDraftYearRef.current = selectedTahun;
    setDrafts((prev) => {
      const next: Record<string, DraftWaliAccount> = {};
      for (const row of normalizedRows) {
        const usePrev = !yearChanged ? prev[row.className] : undefined;
        next[row.className] = {
          fullName: usePrev?.fullName ?? row.fullName,
          username: usePrev?.username ?? row.username,
          waliEmail: usePrev?.waliEmail ?? (row.waliEmail ?? ''),
          nip: usePrev?.nip ?? row.nip,
          newPassword: usePrev?.newPassword ?? '',
        };
      }
      return next;
    });
    if (yearChanged) {
      setSavedNotice(null);
      setRowError(null);
      setGeneratedList([]);
    }
  }, [normalizedRows, selectedTahun]);

  function updateDraft(className: string, field: keyof DraftWaliAccount, value: string) {
    setDrafts((prev) => ({
      ...prev,
      [className]: {
        ...(prev[className] ?? {
          fullName: '',
          username: '',
          waliEmail: '',
          nip: '',
          newPassword: '',
        }),
        [field]: value,
      },
    }));
  }

  function isRowDirty(row: WaliKelasAccount, draft: DraftWaliAccount): boolean {
    const notYetPersisted = !persistedClassSet.has(row.className.trim().toLowerCase());
    return (
      notYetPersisted ||
      draft.fullName.trim() !== row.fullName.trim() ||
      draft.username.trim().toLowerCase() !== row.username.trim().toLowerCase() ||
      draft.waliEmail.trim().toLowerCase() !== (row.waliEmail ?? '').trim().toLowerCase() ||
      draft.nip.trim() !== row.nip.trim() ||
      draft.newPassword.length > 0
    );
  }

  const pendingRows = useMemo(() => {
    return normalizedRows.filter((row) => {
      const d = drafts[row.className];
      if (!d) return !persistedClassSet.has(row.className.trim().toLowerCase());
      return isRowDirty(row, d);
    });
  }, [normalizedRows, drafts, persistedClassSet]);

  async function handleSaveRow(row: WaliKelasAccount) {
    const d = drafts[row.className];
    if (!d) return;
    if (d.newPassword && d.newPassword.length < 6) {
      setRowError('Password baru minimal 6 karakter.');
      return;
    }
    const cleanPayload: SaveWaliAccountInput = {
      tahunPelajaran: selectedTahun,
      username: d.username.trim().toLowerCase(),
      waliEmail: d.waliEmail.trim().toLowerCase(),
      fullName: d.fullName.trim(),
      nip: d.nip.trim(),
      newPassword: d.newPassword || undefined,
    };

    setSavingClass(row.className);
    setRowError(null);
    setSavedNotice(null);
    try {
      await onSaveWaliAccount(row.className, cleanPayload);
      setDrafts((prev) => ({
        ...prev,
        [row.className]: {
          fullName: cleanPayload.fullName || `Wali Kelas ${row.className}`,
          username: cleanPayload.username,
          waliEmail: cleanPayload.waliEmail ?? '',
          nip: cleanPayload.nip,
          newPassword: '',
        },
      }));
      setSavedClass(row.className);
      setSavedNotice(
        isCloudMode
          ? `Akun Wali Kelas ${row.className} (TA ${selectedTahun}) tersimpan permanen di database Cloud.`
          : `Akun Wali Kelas ${row.className} (TA ${selectedTahun}) tersimpan permanen.`
      );
      setTimeout(() => {
        setSavedClass((curr) => (curr === row.className ? null : curr));
      }, 2500);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal menyimpan akun wali kelas.');
    } finally {
      setSavingClass(null);
    }
  }

  async function handleSaveAll() {
    const rowsToSave = pendingRows.length > 0 ? pendingRows : normalizedRows;
    if (rowsToSave.length === 0) return;

    const preparedItems: Array<SaveWaliAccountInput & { className: string }> = [];
    for (const row of rowsToSave) {
      const d = drafts[row.className] ?? {
        fullName: row.fullName,
        username: row.username,
        waliEmail: row.waliEmail ?? '',
        nip: row.nip,
        newPassword: '',
      };
      if (d.newPassword && d.newPassword.length < 6) {
        setRowError(`Password baru untuk Kelas ${row.className} minimal 6 karakter.`);
        return;
      }
      preparedItems.push({
        className: row.className,
        tahunPelajaran: selectedTahun,
        username: d.username.trim().toLowerCase(),
        waliEmail: d.waliEmail.trim().toLowerCase(),
        fullName: d.fullName.trim(),
        nip: d.nip.trim(),
        newPassword: d.newPassword || undefined,
      });
    }

    setSavingAll(true);
    setRowError(null);
    setSavedNotice(null);
    try {
      await onSaveAllWaliAccounts(preparedItems);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const item of preparedItems) {
          next[item.className] = {
            fullName: item.fullName || `Wali Kelas ${item.className}`,
            username: item.username,
            waliEmail: item.waliEmail ?? '',
            nip: item.nip,
            newPassword: '',
          };
        }
        return next;
      });
      setSavedNotice(
        isCloudMode
          ? `${preparedItems.length} akun Wali Kelas (TA ${selectedTahun}) tersimpan permanen di database Cloud.`
          : `${preparedItems.length} akun Wali Kelas (TA ${selectedTahun}) tersimpan permanen.`
      );
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal menyimpan akun wali kelas secara massal.');
    } finally {
      setSavingAll(false);
    }
  }

  async function handleBulkProvision(e: React.FormEvent) {
    e.preventDefault();
    setBulkLoading(true);
    setRowError(null);
    setSavedNotice(null);
    try {
      const creds = await onBulkProvision({
        mode: bulkMode,
        password: bulkMode === 'uniform' ? uniformPassword : undefined,
        overwriteExisting,
        tahunPelajaran: selectedTahun,
      });
      setGeneratedList(creds);
      if (bulkMode === 'uniform') setUniformPassword('');
      setSavedNotice(
        isCloudMode
          ? `Username & password Wali Kelas (TA ${selectedTahun}) telah dibuat dan disimpan permanen di database Cloud.`
          : `Username & password Wali Kelas (TA ${selectedTahun}) telah dibuat dan disimpan permanen.`
      );
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal membuat akun wali kelas massal.');
    } finally {
      setBulkLoading(false);
    }
  }

  function handleCopyCredentials() {
    const text = generatedList
      .map(
        (c) =>
          `Kelas ${c.className} | Nama: ${c.fullName || '-'} | Username: ${c.username} | Password: ${c.password}`
      )
      .join('\n');
    navigator.clipboard?.writeText(text);
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2000);
  }

  function handleDownloadCredentialsCsv() {
    const header = ['Kelas Asuhan', 'Nama Wali Kelas', 'Username', 'Password']
      .map(sanitizeCsvCell)
      .join(',');
    const rows = generatedList.map((c) =>
      [c.className, c.fullName, c.username, c.password].map(sanitizeCsvCell).join(',')
    );
    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Daftar_Akun_Wali_Kelas.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeCount = normalizedRows.filter(
    (r) =>
      persistedClassSet.has(r.className.trim().toLowerCase()) &&
      (Boolean(r.waliEmail) || Boolean(r.hasPassword))
  ).length;

  const perClassRankMap = useMemo(
    () => computePerClassRankMap(students, subjects, school.kelas, school.kkmDefault),
    [students, subjects, school.kelas, school.kkmDefault]
  );

  const filteredNoteStudents = useMemo(() => {
    const list =
      noteClassFilter === 'ALL'
        ? students
        : students.filter(
            (st) => (st.kelas || school.kelas || '').trim().toLowerCase() === noteClassFilter.trim().toLowerCase()
          );
    if (noteSortMode === 'rank') {
      return [...list].sort((a, b) => {
        const ra = perClassRankMap[a.id];
        const rb = perClassRankMap[b.id];
        const aHas = (ra?.completedCount ?? 0) > 0 ? 1 : 0;
        const bHas = (rb?.completedCount ?? 0) > 0 ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        const rankDiff = (ra?.rank ?? 9999) - (rb?.rank ?? 9999);
        if (rankDiff !== 0) return rankDiff;
        return a.name.localeCompare(b.name);
      });
    }
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [students, noteClassFilter, school.kelas, noteSortMode, perClassRankMap]);

  const activeRankClass =
    rankClassFilter && availableClasses.includes(rankClassFilter)
      ? rankClassFilter
      : (availableClasses[0] ?? school.kelas);

  const singleClassRankList = useMemo(() => {
    const list = students.filter(
      (st) =>
        (st.kelas || school.kelas || '').trim().toLowerCase() ===
        (activeRankClass || '').trim().toLowerCase()
    );
    return computeRankedClassList(list, subjects, school.kkmDefault);
  }, [students, activeRankClass, subjects, school.kelas, school.kkmDefault]);

  const focusedRankEntry = useMemo(() => {
    if (singleClassRankList.length === 0) return null;
    return (
      singleClassRankList.find((e) => e.student.id === selectedRankStudentId) ??
      singleClassRankList[0]
    );
  }, [singleClassRankList, selectedRankStudentId]);

  const selectedRankClassWali = useMemo(() => {
    if (!activeRankClass) return null;
    return (
      normalizedRows.find(
        (r) => r.className.trim().toLowerCase() === activeRankClass.trim().toLowerCase()
      ) ?? null
    );
  }, [normalizedRows, activeRankClass]);

  const selectedClassWali = useMemo(() => {
    if (noteClassFilter === 'ALL') return null;
    return (
      normalizedRows.find(
        (r) => r.className.trim().toLowerCase() === noteClassFilter.trim().toLowerCase()
      ) ?? null
    );
  }, [normalizedRows, noteClassFilter]);

  function handleAutoFillStudentNote(st: Student) {
    if (!onUpdateStudent) return;
    const overall = calculateStudentOverallWithKkm(st, subjects, school.kkmDefault);
    const totalAbsence =
      st.attendance.sakit + st.attendance.izin + st.attendance.tanpaKeterangan;
    onUpdateStudent({
      ...st,
      catatan: suggestWaliKelasNote(overall.average, totalAbsence),
    });
    setNoteNotice(`Saran catatan untuk ${st.name} diterapkan dan disimpan.`);
  }

  function handleFillEmptyClassNotes() {
    if (!onUpdateStudent) return;
    let filledCount = 0;
    for (const st of filteredNoteStudents) {
      if (!st.catatan?.trim()) {
        const overall = calculateStudentOverallWithKkm(st, subjects, school.kkmDefault);
        const totalAbsence =
          st.attendance.sakit + st.attendance.izin + st.attendance.tanpaKeterangan;
        onUpdateStudent({
          ...st,
          catatan: suggestWaliKelasNote(overall.average, totalAbsence),
        });
        filledCount += 1;
      }
    }
    setNoteNotice(
      filledCount > 0
        ? `${filledCount} catatan kosong telah diisi saran otomatis.`
        : 'Semua siswa pada filter ini sudah memiliki Catatan Wali Kelas.'
    );
  }

  async function handleSaveSingleNote(st: Student) {
    if (!onSaveStudentNow && !onUpdateStudent) return;
    setSavingNoteId(st.id);
    setNoteError(null);
    try {
      if (onSaveStudentNow) {
        await onSaveStudentNow(st);
      } else if (onUpdateStudent) {
        onUpdateStudent(st);
      }
      setSavedNoteId(st.id);
      setNoteNotice(
        isCloudMode
          ? `Catatan Wali Kelas untuk ${st.name} tersimpan ke database Cloud.`
          : `Catatan Wali Kelas untuk ${st.name} tersimpan.`
      );
      window.setTimeout(() => {
        setSavedNoteId((curr) => (curr === st.id ? null : curr));
      }, 2500);
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Gagal menyimpan Catatan Wali Kelas.');
    } finally {
      setSavingNoteId(null);
    }
  }

  async function handleSaveAllVisibleNotes() {
    if (filteredNoteStudents.length === 0 || (!onSaveStudentNow && !onUpdateStudent)) return;
    setSavingAllNotes(true);
    setNoteError(null);
    try {
      for (const st of filteredNoteStudents) {
        if (onSaveStudentNow) {
          await onSaveStudentNow(st);
        } else if (onUpdateStudent) {
          onUpdateStudent(st);
        }
      }
      setNoteNotice(
        isCloudMode
          ? `${filteredNoteStudents.length} Catatan Wali Kelas berhasil disimpan ke database Cloud.`
          : `${filteredNoteStudents.length} Catatan Wali Kelas berhasil disimpan.`
      );
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Gagal menyimpan semua catatan.');
    } finally {
      setSavingAllNotes(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation + Tahun Ajaran selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 bg-slate-100 border border-slate-200 rounded-md gap-1">
          <button
            type="button"
            onClick={() => setActiveSubTab('akun')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'akun'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-blue-800" />
            Pengaturan Akun Wali Kelas
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('peringkat')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'peringkat'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Award className="w-3.5 h-3.5 text-blue-800" />
            Peringkat Kelas (Akumulasi)
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('catatan')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'catatan'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-blue-800" />
            Catatan Wali Kelas ({students.length} Siswa)
          </button>
        </div>

        <div className="inline-flex items-center gap-2 bg-white border border-slate-200 rounded-md px-3 py-1.5 self-start lg:self-auto shrink-0">
          <Calendar className="w-3.5 h-3.5 text-blue-800 shrink-0" />
          <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Tahun Ajaran:
          </span>
          {onChangeTahunPelajaran ? (
            <select
              value={selectedTahun}
              onChange={(e) => onChangeTahunPelajaran(e.target.value)}
              aria-label="Pilih Tahun Ajaran Wali Kelas"
              className="text-xs font-semibold text-blue-900 bg-transparent focus:outline-none cursor-pointer"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-semibold text-blue-900 font-mono-num">
              {selectedTahun}
            </span>
          )}
        </div>
      </div>

      {activeSubTab === 'peringkat' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">
                Peringkat Kelas {activeRankClass} (Akumulasi per 1 Nama Siswa)
              </h2>
              <p className="text-xs text-slate-600">
                Akumulasi hanya menghitung jumlah nilai seluruh mapel untuk 1 nama siswa tersebut
                (bukan gabungan nilai semua siswa dalam kelas).
              </p>
              {selectedRankClassWali && (
                <p className="text-xs text-blue-900 font-medium">
                  Wali Kelas {selectedRankClassWali.className}: {selectedRankClassWali.fullName}
                  {selectedRankClassWali.waliEmail ? ` (${selectedRankClassWali.waliEmail})` : ''}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                value={activeRankClass}
                onChange={(e) => {
                  setRankClassFilter(e.target.value);
                  setSelectedRankStudentId('');
                }}
                aria-label="Pilih Kelas Peringkat"
                className="px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              >
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>
              {singleClassRankList.length > 0 && (
                <select
                  value={focusedRankEntry?.student.id ?? ''}
                  onChange={(e) => setSelectedRankStudentId(e.target.value)}
                  aria-label="Pilih 1 Nama Siswa"
                  className="px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[200px]"
                >
                  {singleClassRankList.map(({ student: s, overall, rank }) => (
                    <option key={s.id} value={s.id}>
                      {overall.completedCount > 0 ? `#${rank} · ` : ''}
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => {
                  if (activeRankClass) setNoteClassFilter(activeRankClass);
                  setActiveSubTab('catatan');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                Isi Catatan Kelas {activeRankClass}
              </button>
            </div>
          </div>

          {focusedRankEntry && (
            <div className="bg-blue-50/50 border border-blue-200 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-blue-800">
                  Akumulasi Nilai Khusus 1 Nama Siswa ({focusedRankEntry.student.kelas})
                </p>
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {focusedRankEntry.student.name}{' '}
                  <span className="text-xs font-normal font-mono-num text-slate-500">
                    · NIS {focusedRankEntry.student.nis}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-5 shrink-0">
                <div>
                  <p className="text-[11px] text-slate-500">Peringkat di Kelas</p>
                  <p className="text-sm font-semibold text-blue-900 font-mono-num">
                    {focusedRankEntry.overall.completedCount > 0
                      ? `#${focusedRankEntry.rank} dari ${singleClassRankList.length}`
                      : '-'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Akumulasi (1 Siswa)</p>
                  <p className="text-sm font-semibold text-blue-900 font-mono-num">
                    {focusedRankEntry.overall.completedCount > 0
                      ? focusedRankEntry.overall.totalPoints.toFixed(2)
                      : '-'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Rata-rata</p>
                  <p className="text-sm font-semibold text-slate-900 font-mono-num">
                    {formatScore(focusedRankEntry.overall.average)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {singleClassRankList.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
              <p className="text-sm font-medium text-slate-700">
                Belum ada siswa terdaftar di Kelas {activeRankClass}.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 w-24 text-center">Peringkat</th>
                      <th className="py-3 px-4">Nama Siswa</th>
                      <th className="py-3 px-4">NIS / NISN</th>
                      <th className="py-3 px-4 text-right">Mapel Dinilai</th>
                      <th className="py-3 px-4 text-right">Akumulasi (1 Siswa)</th>
                      <th className="py-3 px-4 text-right">Rata-rata Akhir</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {singleClassRankList.map(({ student: st, overall, rank }) => {
                      const hasScore = overall.completedCount > 0;
                      const isTopThree = hasScore && rank <= 3;
                      const isFocused = focusedRankEntry?.student.id === st.id;
                      return (
                        <tr
                          key={st.id}
                          className={`hover:bg-slate-50/70 ${isFocused ? 'bg-blue-50/30' : ''}`}
                        >
                          <td className="py-3 px-4 text-center font-mono-num">
                            <span
                              className={`text-xs font-semibold ${
                                isTopThree
                                  ? 'text-blue-900'
                                  : hasScore
                                    ? 'text-slate-700'
                                    : 'text-slate-400'
                              }`}
                            >
                              {hasScore ? `#${rank}` : '-'}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">
                            <button
                              type="button"
                              onClick={() => setSelectedRankStudentId(st.id)}
                              className="hover:text-blue-800 text-left"
                            >
                              {st.name}
                            </button>
                          </td>
                          <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                            {st.nis}
                            {st.nisn ? ` / ${st.nisn}` : ''}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600">
                            {overall.completedCount} / {overall.totalSubjects}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num font-semibold text-blue-900">
                            {hasScore ? overall.totalPoints.toFixed(2) : '-'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                            {formatScore(overall.average)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : activeSubTab === 'catatan' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">
                Catatan Wali Kelas per Siswa
              </h2>
              <p className="text-xs text-slate-600">
                Catatan yang diisi di sini (maupun dari login Portal Wali Kelas) tampil otomatis pada
                kotak Catatan Wali Kelas di lembar laporan cetak.
              </p>
              {selectedClassWali && (
                <p className="text-xs text-blue-900 font-medium">
                  Wali Kelas {selectedClassWali.className}: {selectedClassWali.fullName}
                  {selectedClassWali.waliEmail ? ` (${selectedClassWali.waliEmail})` : ''}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                value={noteClassFilter}
                onChange={(e) => setNoteClassFilter(e.target.value)}
                aria-label="Filter Kelas Catatan Wali Kelas"
                className="px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              >
                <option value="ALL">Semua Kelas ({students.length})</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    Kelas {cls}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setNoteSortMode('rank')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    noteSortMode === 'rank'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Urut Peringkat
                </button>
                <button
                  type="button"
                  onClick={() => setNoteSortMode('name')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    noteSortMode === 'name'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Urut Nama
                </button>
              </div>

              {onUpdateStudent && filteredNoteStudents.length > 0 && (
                <button
                  type="button"
                  onClick={handleFillEmptyClassNotes}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                  Isi Saran Catatan Kosong
                </button>
              )}

              {(onSaveStudentNow || onUpdateStudent) && filteredNoteStudents.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleSaveAllVisibleNotes()}
                  disabled={savingAllNotes || Boolean(savingNoteId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingAllNotes ? 'Menyimpan...' : 'Simpan Semua Catatan'}
                </button>
              )}
            </div>
          </div>

          {noteNotice && (
            <div className="p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{noteNotice}</span>
            </div>
          )}

          {noteError && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
              {noteError}
            </div>
          )}

          {filteredNoteStudents.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
              <p className="text-sm font-medium text-slate-700">
                Belum ada siswa pada kelas yang dipilih.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
              {filteredNoteStudents.map((st, idx) => {
                const overall = calculateStudentOverallWithKkm(st, subjects, school.kkmDefault);
                const rankInfo = perClassRankMap[st.id];
                const isSavingThis = savingNoteId === st.id;
                const isSavedThis = savedNoteId === st.id;
                return (
                  <div key={st.id} className="p-4 space-y-2.5 hover:bg-slate-50/50">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">
                          <span className="font-mono-num text-xs text-blue-900 mr-2">
                            {rankInfo && rankInfo.completedCount > 0
                              ? `#${rankInfo.rank}`
                              : `${idx + 1}.`}
                          </span>
                          {st.name}
                        </p>
                        <p className="text-xs text-slate-500 font-mono-num">
                          Kelas {st.kelas} · NIS {st.nis} ·{' '}
                          {rankInfo && rankInfo.completedCount > 0
                            ? `Peringkat ${rankInfo.rank}/${rankInfo.classSize} · Akumulasi ${overall.totalPoints.toFixed(2)} · `
                            : ''}
                          Rata-rata {formatScore(overall.average)} · S:{st.attendance.sakit} I:
                          {st.attendance.izin} A:{st.attendance.tanpaKeterangan}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
                        {onUpdateStudent && (
                          <button
                            type="button"
                            onClick={() => handleAutoFillStudentNote(st)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <Sparkles className="w-3 h-3 text-blue-700" />
                            Buat Saran Catatan
                          </button>
                        )}
                        {(onSaveStudentNow || onUpdateStudent) && (
                          <button
                            type="button"
                            onClick={() => void handleSaveSingleNote(st)}
                            disabled={isSavingThis || savingAllNotes}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                              isSavedThis
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-blue-800 text-white hover:bg-blue-900'
                            }`}
                          >
                            {isSavedThis ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Save className="w-3.5 h-3.5" />
                            )}
                            {isSavingThis
                              ? 'Menyimpan...'
                              : isSavedThis
                                ? 'Tersimpan'
                                : 'Simpan Catatan'}
                          </button>
                        )}
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={st.catatan}
                      onChange={(e) => {
                        if (!onUpdateStudent) return;
                        setNoteError(null);
                        onUpdateStudent({ ...st, catatan: e.target.value });
                        setNoteNotice(`Menyimpan catatan ${st.name}...`);
                        if (noteNoticeTimerRef.current) {
                          window.clearTimeout(noteNoticeTimerRef.current);
                        }
                        noteNoticeTimerRef.current = window.setTimeout(() => {
                          setNoteNotice('Catatan Wali Kelas tersimpan otomatis.');
                        }, 450);
                      }}
                      placeholder="Tulis catatan motivasi atau evaluasi dari Wali Kelas..."
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Bulk Provision & Permanent Save Card */}
          <form
            onSubmit={handleBulkProvision}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900">
              Akun Wali Kelas · TA {selectedTahun} ({activeCount}/{normalizedRows.length} Kelas Aktif)
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              {isCloudMode
                ? `Pengaturan Wali Kelas ini berlaku khusus untuk Tahun Ajaran ${selectedTahun} dan tidak menimpa tahun ajaran lainnya. Ubah pilihan Tahun Ajaran di kanan atas untuk mengatur wali kelas tahun berbeda.`
                : `Pengaturan Wali Kelas ini berlaku khusus untuk Tahun Ajaran ${selectedTahun} dan tidak menimpa tahun ajaran lainnya. Ubah pilihan Tahun Ajaran di kanan atas untuk mengatur wali kelas tahun berbeda.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={savingAll || bulkLoading || normalizedRows.length === 0}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                pendingRows.length > 0
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              {savingAll
                ? 'Menyimpan...'
                : pendingRows.length > 0
                  ? `Simpan Permanen (${pendingRows.length})`
                  : 'Simpan Permanen Semua'}
            </button>

            <button
              type="submit"
              disabled={
                bulkLoading || savingAll || (bulkMode === 'uniform' && uniformPassword.length < 6)
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {bulkLoading ? 'Memproses...' : 'Buat Password Semua Wali Kelas'}
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="waliBulkMode"
              checked={bulkMode === 'random'}
              onChange={() => setBulkMode('random')}
              className="accent-blue-800"
            />
            Password Acak Aman (Otomatis per kelas)
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="waliBulkMode"
              checked={bulkMode === 'uniform'}
              onChange={() => setBulkMode('uniform')}
              className="accent-blue-800"
            />
            Password Awal Seragam
          </label>

          {bulkMode === 'uniform' && (
            <input
              type="text"
              minLength={6}
              required
              value={uniformPassword}
              onChange={(e) => setUniformPassword(e.target.value)}
              placeholder="Password awal (min. 6 karakter)"
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700 w-56"
            />
          )}

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={overwriteExisting}
              onChange={(e) => setOverwriteExisting(e.target.checked)}
              className="accent-blue-800"
            />
            Timpa akun yang sudah memiliki password
          </label>
        </div>
      </form>

      {/* Newly Generated Credentials */}
      {generatedList.length > 0 && (
        <div className="bg-white border border-emerald-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 bg-emerald-50/70 border-b border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-emerald-950">
                Daftar Username &amp; Password Wali Kelas Baru ({generatedList.length} Kelas)
              </h3>
              <p className="text-xs text-emerald-800">
                Salin atau unduh daftar ini sekarang untuk dibagikan kepada masing-masing Wali
                Kelas.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-50 whitespace-nowrap shrink-0"
              >
                {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCreds ? 'Disalin' : 'Salin Daftar'}
              </button>
              <button
                type="button"
                onClick={handleDownloadCredentialsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh CSV Akun
              </button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="py-2 px-4">Kelas Asuhan</th>
                  <th className="py-2 px-4">Nama Wali Kelas</th>
                  <th className="py-2 px-4">Username</th>
                  <th className="py-2 px-4">Password</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {generatedList.map((item) => (
                  <tr key={item.className}>
                    <td className="py-2 px-4 font-semibold text-slate-900">
                      Kelas {item.className}
                    </td>
                    <td className="py-2 px-4 text-slate-600">{item.fullName || '-'}</td>
                    <td className="py-2 px-4 font-mono-num text-blue-900 font-semibold">
                      {item.username}
                    </td>
                    <td className="py-2 px-4 font-mono-num text-slate-900 font-semibold">
                      {item.password}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {savedNotice && (
        <div className="p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {rowError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
          {rowError}
        </div>
      )}

      {/* Per-Class Account Editor Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-12 text-center">No</th>
                <th className="py-3 px-4 min-w-[160px]">Kelas Asuhan</th>
                <th className="py-3 px-4 w-20 text-right">Siswa</th>
                <th className="py-3 px-4 min-w-[180px]">Nama Wali Kelas</th>
                <th className="py-3 px-4 min-w-[210px]">Email Google (Cloud)</th>
                <th className="py-3 px-4 min-w-[150px]">Username Login *</th>
                <th className="py-3 px-4 min-w-[175px]">Password</th>
                <th className="py-3 px-4 min-w-[140px]">NIP</th>
                <th className="py-3 px-4 w-36 text-right">Simpan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {normalizedRows.map((row, idx) => {
                const draft = drafts[row.className] ?? {
                  fullName: row.fullName,
                  username: row.username,
                  waliEmail: row.waliEmail ?? '',
                  nip: row.nip,
                  newPassword: '',
                };

                const studentCount = students.filter(
                  (st) => (st.kelas || school.kelas || '').trim() === row.className
                ).length;

                const isPersisted = persistedClassSet.has(row.className.trim().toLowerCase());
                const isDirty = isRowDirty(row, draft);
                const reveal = Boolean(showPasswords[row.className]);

                return (
                  <tr key={row.className} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-center font-mono-num text-xs text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-slate-900">Kelas {row.className}</p>
                      <p className="text-[11px]">
                        {!isPersisted ? (
                          inheritedLegacyClassSet.has(row.className.trim().toLowerCase()) ? (
                            <span className="text-amber-700">
                              Data lama · Klik Simpan untuk TA {selectedTahun}
                            </span>
                          ) : (
                            <span className="text-amber-700">
                              Belum disimpan untuk TA {selectedTahun}
                            </span>
                          )
                        ) : row.waliEmail && row.hasPassword ? (
                          <span className="text-emerald-700">Tersimpan • Cloud &amp; Password</span>
                        ) : row.waliEmail ? (
                          <span className="text-emerald-700">Tersimpan • Cloud: {row.waliEmail}</span>
                        ) : row.hasPassword ? (
                          <span className="text-emerald-700">Tersimpan • Password aktif</span>
                        ) : (
                          <span className="text-slate-600">Tersimpan • Belum ada password</span>
                        )}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-xs text-slate-600">
                      {studentCount}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.fullName}
                        onChange={(e) => updateDraft(row.className, 'fullName', e.target.value)}
                        placeholder="Nama & gelar wali kelas"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="email"
                        value={draft.waliEmail}
                        onChange={(e) => updateDraft(row.className, 'waliEmail', e.target.value)}
                        placeholder="walikelas@gmail.com"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.username}
                        onChange={(e) => updateDraft(row.className, 'username', e.target.value)}
                        placeholder={defaultUsernameForClass(row.className)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <div className="relative">
                        <input
                          type={reveal ? 'text' : 'password'}
                          value={draft.newPassword}
                          onChange={(e) => updateDraft(row.className, 'newPassword', e.target.value)}
                          placeholder={row.hasPassword ? 'Isi untuk ubah' : 'Min. 6 karakter'}
                          className="w-full pl-2.5 pr-8 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowPasswords((prev) => ({
                              ...prev,
                              [row.className]: !prev[row.className],
                            }))
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          aria-label="Lihat password"
                        >
                          {reveal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.nip}
                        onChange={(e) => updateDraft(row.className, 'nip', e.target.value)}
                        placeholder="NIP"
                        className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleSaveRow(row)}
                        disabled={savingClass === row.className || savingAll}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          savedClass === row.className
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : isDirty
                              ? 'bg-blue-800 text-white hover:bg-blue-900'
                              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {savedClass === row.className ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Tersimpan
                          </>
                        ) : (
                          <>
                            {draft.newPassword ? (
                              <KeyRound className="w-3.5 h-3.5" />
                            ) : (
                              <Save className="w-3.5 h-3.5" />
                            )}
                            {savingClass === row.className ? 'Menyimpan...' : 'Simpan'}
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
