import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  GraduationCap,
  LayoutGrid,
  LogOut,
  Menu,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { SchoolConfig, Student, Subject } from '../types/sas';
import {
  calculateClassSubjectAverage,
  calculateSubjectAverage,
  formatScore,
  formatSumatifDetails,
} from '../utils/calculations';
import { getAppName } from '../constants/defaultData';
import { AppBrandLogo } from './AppBrandLogo';

interface TeacherPortalViewProps {
  teacherUsername: string;
  teacherDisplayName: string;
  subjects: Subject[];
  students: Student[];
  school: SchoolConfig;
  initialSubjectId?: string;
  onSaveStudentSubjectScores: (studentId: string, subjectId: string, scores: number[]) => Promise<void>;
  onBatchSaveSubjectScores: (
    subjectId: string,
    updates: Array<{ studentId: string; scores: number[] }>
  ) => Promise<void>;
  onBackToAdmin?: () => void;
  onSignOut: () => void;
}

export function TeacherPortalView({
  teacherUsername,
  teacherDisplayName,
  subjects,
  students,
  school,
  initialSubjectId,
  onSaveStudentSubjectScores,
  onBatchSaveSubjectScores,
  onBackToAdmin,
  onSignOut,
}: TeacherPortalViewProps) {
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    initialSubjectId && subjects.some((s) => s.id === initialSubjectId)
      ? initialSubjectId
      : (subjects[0]?.id ?? '')
  );
  // 'OVERVIEW' shows Menu Daftar Kelas; 'ALL' or '<className>' shows the score input sheet
  const [activeClassMenu, setActiveClassMenu] = useState<string>(() => {
    const firstSubj =
      (initialSubjectId && subjects.find((s) => s.id === initialSubjectId)) || subjects[0];
    if (!firstSubj) return 'OVERVIEW';
    const classes = Array.from(
      new Set(
        students
          .filter((st) => st.enrolledSubjectIds.length === 0 || st.enrolledSubjectIds.includes(firstSubj.id))
          .map((st) => (st.kelas || school.kelas || 'Umum').trim())
      )
    ).sort((a, b) => a.localeCompare(b));
    return classes[0] ?? 'OVERVIEW';
  });
  const [mode, setMode] = useState<'grid' | 'paste'>('grid');
  const [pasteText, setPasteText] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('append');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Live optimistic score state so typing updates Rerata Nilai instantaneously
  const [draftScores, setDraftScores] = useState<Record<string, Array<number | ''>>>({});
  const saveTimersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (initialSubjectId && subjects.some((s) => s.id === initialSubjectId)) {
      setSelectedSubjectId(initialSubjectId);
    }
  }, [initialSubjectId, subjects]);

  useEffect(() => {
    const timers = saveTimersRef.current;
    return () => {
      for (const timerId of Object.values(timers)) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0];

  // Clear local draft overrides when switching subject and keep activeClassMenu valid
  useEffect(() => {
    setDraftScores({});
    setErrorNote(null);
    if (!activeSubject) return;
    if (activeClassMenu !== 'OVERVIEW' && activeClassMenu !== 'ALL') {
      const hasClass = students.some(
        (st) =>
          (st.enrolledSubjectIds.length === 0 || st.enrolledSubjectIds.includes(activeSubject.id)) &&
          (st.kelas || school.kelas || 'Umum').trim() === activeClassMenu
      );
      if (!hasClass) {
        const classes = Array.from(
          new Set(
            students
              .filter(
                (st) =>
                  st.enrolledSubjectIds.length === 0 ||
                  st.enrolledSubjectIds.includes(activeSubject.id)
              )
              .map((st) => (st.kelas || school.kelas || 'Umum').trim())
          )
        ).sort((a, b) => a.localeCompare(b));
        setActiveClassMenu(classes[0] ?? 'OVERVIEW');
      }
    }
  }, [activeSubject?.id]);

  // All students enrolled in active subject
  const subjectStudents = useMemo(() => {
    if (!activeSubject) return [];
    return students.filter(
      (st) => st.enrolledSubjectIds.length === 0 || st.enrolledSubjectIds.includes(activeSubject.id)
    );
  }, [students, activeSubject]);

  // Helper to read effective scores (live draft if edited, otherwise server state)
  function getEffectiveScores(student: Student): Array<number | ''> {
    if (!activeSubject) return [];
    const key = `${student.id}__${activeSubject.id}`;
    if (draftScores[key]) return draftScores[key];
    return student.scores[activeSubject.id] ?? [];
  }

  function getNumericScores(student: Student): number[] {
    return getEffectiveScores(student).filter(
      (v): v is number => typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v)
    );
  }

  // Distinct classes with stats for Menu Kelas
  const classSummaries = useMemo(() => {
    const classMap = new Map<string, Student[]>();
    for (const st of subjectStudents) {
      const k = (st.kelas || school.kelas || 'Umum').trim();
      if (!classMap.has(k)) classMap.set(k, []);
      classMap.get(k)!.push(st);
    }

    return Array.from(classMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([className, list]) => {
        const scored = activeSubject
          ? list.filter((s) => calculateSubjectAverage(s.scores[activeSubject.id]) !== null).length
          : 0;
        const avg = activeSubject
          ? calculateClassSubjectAverage(list, activeSubject.id)
          : null;
        return {
          className,
          students: list,
          studentCount: list.length,
          scoredCount: scored,
          average: avg,
        };
      });
  }, [subjectStudents, activeSubject, school.kelas]);

  const taughtStudents = useMemo(() => {
    if (activeClassMenu === 'OVERVIEW' || activeClassMenu === 'ALL') {
      return subjectStudents;
    }
    return subjectStudents.filter((s) => (s.kelas || school.kelas || 'Umum') === activeClassMenu);
  }, [subjectStudents, activeClassMenu, school.kelas]);

  const maxSlots = useMemo(() => {
    if (!activeSubject) return 2;
    let max = 1;
    for (const st of taughtStudents) {
      const len = getEffectiveScores(st).length;
      if (len > max) max = len;
    }
    return Math.max(max, 2);
  }, [taughtStudents, activeSubject, draftScores]);

  const overallSubjAvg = useMemo(() => {
    if (!activeSubject) return null;
    let sum = 0;
    let count = 0;
    for (const st of taughtStudents) {
      const avg = calculateSubjectAverage(getNumericScores(st));
      if (avg !== null) {
        sum += avg;
        count += 1;
      }
    }
    return count > 0 ? sum / count : null;
  }, [taughtStudents, activeSubject, draftScores]);

  const scoredCount = useMemo(() => {
    if (!activeSubject) return 0;
    return taughtStudents.filter((s) => calculateSubjectAverage(getNumericScores(s)) !== null).length;
  }, [taughtStudents, activeSubject, draftScores]);

  function openClassMenu(targetClass: string) {
    setActiveClassMenu(targetClass);
    setMode('grid');
    setMobileMenuOpen(false);
  }

  function handleCellChange(student: Student, slotIdx: number, raw: string) {
    if (!activeSubject) return;
    const key = `${student.id}__${activeSubject.id}`;
    const current = [...getEffectiveScores(student)];
    while (current.length <= slotIdx) {
      current.push('');
    }

    const normalized = raw.replace(',', '.').trim();
    if (normalized === '') {
      current[slotIdx] = '';
    } else {
      const parsed = Number(normalized);
      if (Number.isNaN(parsed)) return;
      current[slotIdx] = Math.max(0, Math.min(100, parsed));
    }

    setDraftScores((prev) => ({ ...prev, [key]: current }));
    setErrorNote(null);
    setStatusNote('Menyimpan...');

    const cleanNumeric = current.filter(
      (v): v is number => typeof v === 'number' && !Number.isNaN(v) && Number.isFinite(v)
    );

    if (saveTimersRef.current[key]) {
      window.clearTimeout(saveTimersRef.current[key]);
    }
    saveTimersRef.current[key] = window.setTimeout(() => {
      void onSaveStudentSubjectScores(student.id, activeSubject.id, cleanNumeric)
        .then(() => {
          setStatusNote(`Nilai ${student.name} tersimpan`);
        })
        .catch((err) => {
          setStatusNote(null);
          setErrorNote(
            err instanceof Error
              ? err.message
              : `Gagal menyimpan nilai ${student.name}. Periksa koneksi atau izin akses.`
          );
        });
    }, 350);
  }

  async function addColumnToAll() {
    if (!activeSubject) return;
    const targetLen = maxSlots + 1;
    const updates = taughtStudents.map((st) => {
      const arr = [...getNumericScores(st)];
      while (arr.length < targetLen) {
        arr.push(0);
      }
      return { studentId: st.id, scores: arr };
    });
    const nextDrafts: Record<string, Array<number | ''>> = { ...draftScores };
    for (const u of updates) {
      nextDrafts[`${u.studentId}__${activeSubject.id}`] = u.scores;
    }
    setDraftScores(nextDrafts);
    setErrorNote(null);
    setStatusNote('Menyimpan kolom...');
    try {
      await onBatchSaveSubjectScores(activeSubject.id, updates);
      setStatusNote(`Kolom Nilai ${targetLen} ditambahkan`);
    } catch (err) {
      setStatusNote(null);
      setErrorNote(err instanceof Error ? err.message : 'Gagal menambahkan kolom nilai.');
    }
  }

  async function removeLastColumnFromAll() {
    if (!activeSubject || maxSlots <= 1) return;
    const updates = taughtStudents.map((st) => {
      const arr = [...getNumericScores(st)];
      if (arr.length >= maxSlots) {
        arr.splice(maxSlots - 1, 1);
      }
      return { studentId: st.id, scores: arr };
    });
    const nextDrafts: Record<string, Array<number | ''>> = { ...draftScores };
    for (const u of updates) {
      nextDrafts[`${u.studentId}__${activeSubject.id}`] = u.scores;
    }
    setDraftScores(nextDrafts);
    setErrorNote(null);
    setStatusNote('Menghapus kolom...');
    try {
      await onBatchSaveSubjectScores(activeSubject.id, updates);
      setStatusNote(`Kolom Nilai ${maxSlots} dihapus`);
    } catch (err) {
      setStatusNote(null);
      setErrorNote(err instanceof Error ? err.message : 'Gagal menghapus kolom nilai.');
    }
  }

  const parsedPastePreview = useMemo(() => {
    if (!pasteText.trim()) return [];
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    return lines.map((line) => {
      const cols = line.includes('\t')
        ? line.split('\t')
        : line.includes(';')
          ? line.split(';')
          : line.split(',');

      const identifier = (cols[0] ?? '').trim();
      const scoreCols = cols
        .slice(1)
        .map((c) => Number(c.trim().replace(',', '.')))
        .filter((n) => !Number.isNaN(n) && Number.isFinite(n));

      const matched = taughtStudents.find(
        (s) =>
          s.nis.toLowerCase() === identifier.toLowerCase() ||
          s.nisn.toLowerCase() === identifier.toLowerCase() ||
          s.name.toLowerCase() === identifier.toLowerCase() ||
          s.name.toLowerCase().includes(identifier.toLowerCase())
      );

      return {
        identifier,
        scores: scoreCols,
        matchedStudent: matched ?? null,
      };
    });
  }, [pasteText, taughtStudents]);

  async function applyPastedScores() {
    if (!activeSubject) return;
    const validMatches = parsedPastePreview.filter(
      (p) => p.matchedStudent !== null && p.scores.length > 0
    );
    if (validMatches.length === 0) return;

    const updates = validMatches.map((m) => {
      const st = m.matchedStudent!;
      const existing = getNumericScores(st);
      const merged = importMode === 'replace' ? m.scores : [...existing, ...m.scores];
      return { studentId: st.id, scores: merged };
    });

    const nextDrafts: Record<string, Array<number | ''>> = { ...draftScores };
    for (const u of updates) {
      nextDrafts[`${u.studentId}__${activeSubject.id}`] = u.scores;
    }
    setDraftScores(nextDrafts);
    setErrorNote(null);
    setStatusNote('Menyimpan nilai...');
    try {
      await onBatchSaveSubjectScores(activeSubject.id, updates);
      setStatusNote(`Berhasil menyimpan nilai untuk ${updates.length} siswa.`);
      setPasteText('');
      setMode('grid');
    } catch (err) {
      setStatusNote(null);
      setErrorNote(err instanceof Error ? err.message : 'Gagal menyimpan nilai dari Excel.');
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Sidebar with Menu Kelas */}
      <aside className="lg:w-64 lg:shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <AppBrandLogo
              appName={getAppName(school.appName)}
              logoUrl={school.appLogoUrl}
              logoPreset={school.appLogoPreset}
              logoColor={school.appLogoColor}
              size="sm"
            />
            <div className="min-w-0">
              <span className="font-display font-bold text-base tracking-tight text-slate-900 block leading-tight truncate">
                {getAppName(school.appName)}
              </span>
              <span className="text-[11px] text-slate-500 block">Portal Guru Mapel</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-md"
            aria-label="Toggle Menu Kelas"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        <nav className={`${mobileMenuOpen ? 'block' : 'hidden'} lg:block p-3 space-y-5 flex-1`}>
          {/* Subject Picker if teaching >1 subject */}
          {subjects.length > 0 && (
            <div className="px-2 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">Mata Pelajaran</p>
              {subjects.length > 1 ? (
                <select
                  value={activeSubject?.id ?? ''}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-md">
                  <BookOpen className="w-3.5 h-3.5 text-blue-800 shrink-0" />
                  <span className="truncate">{activeSubject?.name}</span>
                </div>
              )}
            </div>
          )}

          {/* Menu Kelas Section */}
          <div className="space-y-1">
            <p className="px-3 text-[11px] font-semibold text-slate-500">Menu Kelas</p>

            <button
              type="button"
              onClick={() => openClassMenu('OVERVIEW')}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-md transition-colors ${
                activeClassMenu === 'OVERVIEW'
                  ? 'bg-blue-50 text-blue-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <LayoutGrid
                  className={`w-4 h-4 shrink-0 ${
                    activeClassMenu === 'OVERVIEW' ? 'text-blue-800' : 'text-slate-400'
                  }`}
                />
                <span>Daftar Kelas</span>
              </span>
              <span className="text-xs font-mono-num text-slate-500">{classSummaries.length}</span>
            </button>

            <button
              type="button"
              onClick={() => openClassMenu('ALL')}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-md transition-colors ${
                activeClassMenu === 'ALL'
                  ? 'bg-blue-50 text-blue-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Users
                  className={`w-4 h-4 shrink-0 ${
                    activeClassMenu === 'ALL' ? 'text-blue-800' : 'text-slate-400'
                  }`}
                />
                <span>Semua Kelas</span>
              </span>
              <span className="text-xs font-mono-num text-slate-500">{subjectStudents.length}</span>
            </button>

            <div className="pt-1 space-y-0.5">
              {classSummaries.map((cls) => {
                const isActive = activeClassMenu === cls.className;
                return (
                  <button
                    key={cls.className}
                    type="button"
                    onClick={() => openClassMenu(cls.className)}
                    className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-md transition-colors ${
                      isActive
                        ? 'bg-blue-50 text-blue-900'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 truncate">
                      <GraduationCap
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-blue-800' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">Kelas {cls.className}</span>
                    </span>
                    <span className="text-xs font-mono-num text-slate-500 shrink-0">
                      {cls.studentCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Bottom Teacher Profile & Sign Out */}
        <div className="hidden lg:block p-4 border-t border-slate-200 text-xs text-slate-500 space-y-3">
          {onBackToAdmin && (
            <button
              type="button"
              onClick={onBackToAdmin}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Kembali ke Akun Guru Mapel
            </button>
          )}
          <div className="space-y-0.5">
            <p className="font-medium text-slate-800 truncate">{school.namaSekolah}</p>
            <p>
              Semester {school.semester} · {school.tahunPelajaran}
            </p>
          </div>
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium text-slate-800 truncate">{teacherDisplayName}</p>
              <p className="text-[11px] font-mono-num text-slate-500 truncate">@{teacherUsername}</p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Keluar"
              className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-slate-100 shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-semibold text-slate-900 truncate">
              {!activeSubject
                ? 'Portal Guru Mata Pelajaran'
                : activeClassMenu === 'OVERVIEW'
                  ? `Daftar Kelas — ${activeSubject.name}`
                  : activeClassMenu === 'ALL'
                    ? `Input Nilai Semua Kelas — ${activeSubject.name}`
                    : `Input Nilai Kelas ${activeClassMenu} — ${activeSubject.name}`}
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Pengampu: {activeSubject?.teacherName || teacherDisplayName} · KKTP/KKM Acuan:{' '}
              {school.kkmDefault}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {statusNote && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 mr-2">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {statusNote}
              </span>
            )}
            {onBackToAdmin && (
              <button
                type="button"
                onClick={onBackToAdmin}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Kembali ke Admin
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto space-y-6">
          {errorNote && (
            <div className="p-3.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorNote}</span>
            </div>
          )}

          {!activeSubject ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                Akun Anda ({teacherUsername}) belum memiliki mata pelajaran yang ditugaskan.
              </p>
              <p className="text-xs text-slate-600">
                Hubungi Admin / Wali Kelas untuk menautkan akun ini pada mata pelajaran yang Anda
                ampu.
              </p>
            </div>
          ) : (
            <>
              {activeClassMenu === 'OVERVIEW' ? (
                /* Menu Daftar Kelas Overview */
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 bg-white rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                    <div className="p-4">
                      <p className="text-xs font-medium text-slate-500">Total Kelas Diajar</p>
                      <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
                        {classSummaries.length}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">{activeSubject.name}</p>
                    </div>
                    <div className="p-4">
                      <p className="text-xs font-medium text-slate-500">Total Siswa Diajar</p>
                      <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
                        {subjectStudents.length}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">Tersebar di semua kelas</p>
                    </div>
                    <div className="p-4">
                      <p className="text-xs font-medium text-slate-500">Rerata Seluruh Kelas</p>
                      <p className="mt-1 text-2xl font-semibold text-blue-900 font-mono-num">
                        {formatScore(calculateClassSubjectAverage(subjectStudents, activeSubject.id))}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        KKTP / KKM: {school.kkmDefault}
                      </p>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900">
                          Daftar Kelas — {activeSubject.name}
                        </h2>
                        <p className="text-xs text-slate-500">
                          Pilih salah satu kelas di bawah ini atau dari Menu Kelas di sebelah kiri
                          untuk mulai mengisi nilai siswa.
                        </p>
                      </div>
                    </div>

                    {classSummaries.length === 0 ? (
                      <div className="p-10 text-center space-y-1.5">
                        <p className="text-sm font-medium text-slate-700">
                          Belum ada kelas atau siswa untuk mata pelajaran ini.
                        </p>
                        <p className="text-xs text-slate-500">
                          Hubungi Admin / Wali Kelas untuk menambahkan daftar siswa atau kelas pada
                          mata pelajaran ini.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                              <th className="py-3 px-4 w-12 text-center">No</th>
                              <th className="py-3 px-4">Nama Kelas</th>
                              <th className="py-3 px-4 text-right">Jumlah Siswa</th>
                              <th className="py-3 px-4 text-right">Sudah Dinilai</th>
                              <th className="py-3 px-4 text-right">Rerata Kelas</th>
                              <th className="py-3 px-4 text-right">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {classSummaries.map((cls, idx) => (
                              <tr key={cls.className} className="hover:bg-slate-50/70">
                                <td className="py-3 px-4 text-center font-mono-num text-xs text-slate-500">
                                  {idx + 1}
                                </td>
                                <td className="py-3 px-4 font-semibold text-slate-900">
                                  Kelas {cls.className}
                                </td>
                                <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                                  {cls.studentCount} siswa
                                </td>
                                <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                                  {cls.scoredCount} / {cls.studentCount}
                                </td>
                                <td className="py-3 px-4 text-right font-mono-num font-semibold text-blue-900">
                                  {formatScore(cls.average)}
                                </td>
                                <td className="py-3 px-4 text-right">
                                  <button
                                    type="button"
                                    onClick={() => openClassMenu(cls.className)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
                                  >
                                    Input Nilai
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Class Grading Sheet */
                <div className="space-y-6">
                  {/* KPI Bar for Active Class */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 bg-white rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                    <div className="p-4">
                      <p className="text-xs font-medium text-slate-500">Kelas Aktif</p>
                      <p className="mt-1 text-xl font-semibold text-slate-900">
                        {activeClassMenu === 'ALL' ? 'Semua Kelas' : `Kelas ${activeClassMenu}`}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">{activeSubject.name}</p>
                    </div>
                    <div className="p-4">
                      <p className="text-xs font-medium text-slate-500">Progress Penilaian</p>
                      <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
                        {scoredCount} / {taughtStudents.length}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">Siswa sudah memiliki nilai</p>
                    </div>
                    <div className="p-4">
                      <p className="text-xs font-medium text-slate-500">Rerata Nilai Mapel</p>
                      <p className="mt-1 text-2xl font-semibold text-blue-900 font-mono-num">
                        {formatScore(overallSubjAvg)}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">KKTP / KKM: {school.kkmDefault}</p>
                    </div>
                  </div>

                  {/* Mode Switch & Column Controls */}
                  <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="inline-flex items-center p-1 bg-slate-100 rounded-md self-start">
                      <button
                        type="button"
                        onClick={() => setMode('grid')}
                        className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                          mode === 'grid'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Tabel Input Nilai
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('paste')}
                        className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                          mode === 'paste'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Tempel dari Excel / CSV
                      </button>
                    </div>

                    {mode === 'grid' && (
                      <div className="flex items-center gap-2 shrink-0">
                        {maxSlots > 1 && (
                          <button
                            type="button"
                            onClick={removeLastColumnFromAll}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus Kolom N{maxSlots}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={addColumnToAll}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Tambah Kolom Nilai {maxSlots + 1}
                        </button>
                      </div>
                    )}
                  </div>

                  {mode === 'grid' ? (
                    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                              <th className="py-2.5 px-4 w-12 text-center">No</th>
                              <th className="py-2.5 px-4 w-24">NIS</th>
                              <th className="py-2.5 px-4 min-w-[210px]">Nama Siswa</th>
                              <th className="py-2.5 px-4 w-24">Kelas</th>
                              {Array.from({ length: maxSlots }).map((_, idx) => (
                                <th key={idx} className="py-2.5 px-2.5 text-right w-28">
                                  Nilai {idx + 1}
                                </th>
                              ))}
                              <th className="py-2.5 px-4 text-right bg-blue-50/70 text-blue-900 w-28">
                                Rerata Nilai
                              </th>
                              <th className="py-2.5 px-4 min-w-[210px]">Rincian Tercetak</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {taughtStudents.map((student, sIdx) => {
                              const arr = getEffectiveScores(student);
                              const numericArr = getNumericScores(student);
                              const avg = calculateSubjectAverage(numericArr);
                              const belowKkm =
                                avg !== null && Number(avg.toFixed(2)) < school.kkmDefault;

                              return (
                                <tr key={student.id} className="hover:bg-slate-50/60">
                                  <td className="py-2 px-4 text-center font-mono-num text-xs text-slate-500">
                                    {sIdx + 1}
                                  </td>
                                  <td className="py-2 px-4 font-mono-num text-xs text-slate-500">
                                    {student.nis}
                                  </td>
                                  <td className="py-2 px-4 font-medium text-slate-900">
                                    {student.name}
                                  </td>
                                  <td className="py-2 px-4 text-xs text-slate-600">
                                    {student.kelas}
                                  </td>
                                  {Array.from({ length: maxSlots }).map((_, slotIdx) => {
                                    const val = arr[slotIdx];
                                    return (
                                      <td key={slotIdx} className="py-1.5 px-2">
                                        <input
                                          type="number"
                                          step="0.01"
                                          min={0}
                                          max={100}
                                          value={
                                            val === undefined || val === '' || Number.isNaN(val)
                                              ? ''
                                              : val
                                          }
                                          placeholder="-"
                                          onChange={(e) =>
                                            handleCellChange(student, slotIdx, e.target.value)
                                          }
                                          className="w-full px-2 py-1.5 text-xs font-mono-num text-right border border-slate-200 rounded focus:outline-none focus:border-blue-700 bg-white"
                                        />
                                      </td>
                                    );
                                  })}
                                  <td className="py-2 px-4 text-right font-mono-num font-semibold bg-blue-50/30">
                                    <span className={belowKkm ? 'text-red-700' : 'text-blue-900'}>
                                      {formatScore(avg)}
                                    </span>
                                  </td>
                                  <td className="py-2 px-4 text-xs text-slate-600">
                                    {formatSumatifDetails(numericArr)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Tempel Nilai dari Excel / CSV —{' '}
                          {activeClassMenu === 'ALL' ? 'Semua Kelas' : `Kelas ${activeClassMenu}`}
                        </h3>
                        <p className="mt-1 text-xs text-slate-600">
                          Salin baris dari Excel dengan format:{' '}
                          <span className="font-mono-num bg-slate-100 px-1.5 py-0.5 rounded">
                            NIS atau Nama Siswa [Tab] Nilai 1 [Tab] Nilai 2 ...
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="teacherImportMode"
                            checked={importMode === 'append'}
                            onChange={() => setImportMode('append')}
                            className="accent-blue-800"
                          />
                          Tambahkan sebagai Nilai Baru
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="teacherImportMode"
                            checked={importMode === 'replace'}
                            onChange={() => setImportMode('replace')}
                            className="accent-blue-800"
                          />
                          Timpa nilai lama pada mapel ini
                        </label>
                      </div>

                      <textarea
                        rows={6}
                        value={pasteText}
                        onChange={(e) => setPasteText(e.target.value)}
                        placeholder={`13154\t85\t90\n13142\t88\t92`}
                        className="w-full px-3 py-2.5 text-xs font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                      />

                      {parsedPastePreview.length > 0 && (
                        <div className="border border-slate-200 rounded-md divide-y divide-slate-100 text-xs max-h-48 overflow-y-auto">
                          {parsedPastePreview.map((row, idx) => (
                            <div
                              key={idx}
                              className="px-3 py-2 flex items-center justify-between gap-4"
                            >
                              <span>
                                <span className="font-mono-num text-slate-500 mr-2">
                                  {row.identifier}
                                </span>
                                {row.matchedStudent ? (
                                  <span className="font-medium text-emerald-700">
                                    {row.matchedStudent.name} ({row.matchedStudent.kelas})
                                  </span>
                                ) : (
                                  <span className="text-red-600">Tidak cocok di kelas ini</span>
                                )}
                              </span>
                              <span className="font-mono-num text-slate-700">
                                {row.scores.length > 0 ? row.scores.join(', ') : '-'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={applyPastedScores}
                          disabled={
                            parsedPastePreview.filter(
                              (p) => p.matchedStudent && p.scores.length > 0
                            ).length === 0
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-40"
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" />
                          Simpan Nilai Kelas
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
