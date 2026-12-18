import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  LayoutGrid,
  LogOut,
  Menu,
  Printer,
  Save,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { PrintOptions, SchoolConfig, Student, Subject, WaliKelasAccount } from '../types/sas';
import {
  calculateStudentOverallWithKkm,
  calculateSubjectAverage,
  computePerClassRankMap,
  computeRankedClassList,
  formatScore,
  formatSumatifDetails,
  groupSubjects,
  StudentClassRankInfo,
  suggestWaliKelasNote,
} from '../utils/calculations';
import { getAppName } from '../constants/defaultData';
import { AppBrandLogo } from './AppBrandLogo';
import { ClassLedgerView } from './ClassLedgerView';
import { PrintPreviewView } from './PrintPreviewView';

interface WaliKelasPortalViewProps {
  username: string;
  displayName: string;
  nip?: string;
  managedClasses: string[];
  waliProfiles: WaliKelasAccount[];
  school: SchoolConfig;
  printOptions: PrintOptions;
  subjects: Subject[];
  students: Student[];
  onSaveStudentNotes: (
    studentId: string,
    payload: {
      attendance: { sakit: number; izin: number; tanpaKeterangan: number };
      catatan: string;
    }
  ) => Promise<void>;
  onSignOut: () => void;
}

type WaliPortalTab = 'asuhan' | 'rekap' | 'catatan' | 'cetak';

export function WaliKelasPortalView({
  username,
  displayName,
  nip,
  managedClasses,
  waliProfiles,
  school,
  printOptions: initialPrintOptions,
  subjects,
  students,
  onSaveStudentNotes,
  onSignOut,
}: WaliKelasPortalViewProps) {
  const [activeTab, setActiveTab] = useState<WaliPortalTab>('asuhan');
  const [selectedClass, setSelectedClass] = useState<string>(() => managedClasses[0] ?? 'ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => students[0]?.id ?? '');
  const [localPrintOptions, setLocalPrintOptions] = useState<PrintOptions>(initialPrintOptions);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savingNow, setSavingNow] = useState(false);

  const saveTimerRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (managedClasses.length > 0 && selectedClass !== 'ALL' && !managedClasses.includes(selectedClass)) {
      setSelectedClass(managedClasses[0]);
    } else if (managedClasses.length === 1 && selectedClass === 'ALL') {
      setSelectedClass(managedClasses[0]);
    }
  }, [managedClasses]);

  useEffect(() => {
    if (!selectedStudentId || !students.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(students[0]?.id ?? '');
    }
  }, [students, selectedStudentId]);

  const [rankingClass, setRankingClass] = useState<string>(() => managedClasses[0] ?? '');
  const [selectedRankStudentId, setSelectedRankStudentId] = useState<string>('');

  useEffect(() => {
    if (managedClasses.length > 0 && !managedClasses.includes(rankingClass)) {
      setRankingClass(managedClasses[0]);
    }
  }, [managedClasses, rankingClass]);

  const perClassRankMap = useMemo(
    () => computePerClassRankMap(students, subjects, school.kelas, school.kkmDefault),
    [students, subjects, school.kelas, school.kkmDefault]
  );

  const classCards = useMemo(() => {
    return managedClasses.map((cls) => {
      const classStudents = students.filter(
        (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === cls.trim().toLowerCase()
      );
      const profile = waliProfiles.find(
        (w) => w.className.trim().toLowerCase() === cls.trim().toLowerCase()
      );
      const rankedEntries = computeRankedClassList(classStudents, subjects, school.kkmDefault);
      const scoredEntries = rankedEntries.filter((e) => e.overall.average !== null);

      const classAvg =
        scoredEntries.length > 0
          ? scoredEntries.reduce((acc, x) => acc + (x.overall.average ?? 0), 0) / scoredEntries.length
          : null;

      const topEntry = scoredEntries[0] ?? null;

      return {
        className: cls,
        fullName: profile?.fullName || displayName,
        nip: profile?.nip || nip || '',
        studentCount: classStudents.length,
        scoredCount: scoredEntries.length,
        classAvg,
        topStudent: topEntry
          ? {
              name: topEntry.student.name,
              avg: topEntry.overall.average ?? 0,
              totalPoints: topEntry.overall.totalPoints,
            }
          : null,
      };
    });
  }, [managedClasses, students, waliProfiles, subjects, school.kelas, school.kkmDefault, displayName, nip]);

  const activeRankingClass =
    rankingClass && managedClasses.includes(rankingClass)
      ? rankingClass
      : (managedClasses[0] ?? '');

  const rankedClassEntries = useMemo(() => {
    if (!activeRankingClass) return [];
    const list = students.filter(
      (s) =>
        (s.kelas || school.kelas || '').trim().toLowerCase() ===
        activeRankingClass.trim().toLowerCase()
    );
    return computeRankedClassList(list, subjects, school.kkmDefault);
  }, [activeRankingClass, students, subjects, school.kelas, school.kkmDefault]);

  const focusedRankEntry = useMemo(() => {
    if (rankedClassEntries.length === 0) return null;
    return (
      rankedClassEntries.find((e) => e.student.id === selectedRankStudentId) ??
      rankedClassEntries[0]
    );
  }, [rankedClassEntries, selectedRankStudentId]);

  const activeClassStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    return students.filter(
      (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === selectedClass.trim().toLowerCase()
    );
  }, [students, selectedClass, school.kelas]);

  const activeStudent =
    activeClassStudents.find((s) => s.id === selectedStudentId) ?? activeClassStudents[0] ?? students[0];

  const effectiveSchoolForPrint = useMemo<SchoolConfig>(() => {
    const targetCls =
      selectedClass !== 'ALL' ? selectedClass : (activeStudent?.kelas || managedClasses[0] || school.kelas);
    const matchedProfile = waliProfiles.find(
      (w) => w.className.trim().toLowerCase() === targetCls.trim().toLowerCase()
    );
    return {
      ...school,
      kelas: targetCls,
      waliKelasNama: matchedProfile?.fullName || displayName || school.waliKelasNama,
      waliKelasNip: matchedProfile?.nip ?? nip ?? school.waliKelasNip,
    };
  }, [school, selectedClass, activeStudent?.kelas, managedClasses, waliProfiles, displayName, nip]);

  function scheduleStudentSave(
    studentId: string,
    payload: { attendance: { sakit: number; izin: number; tanpaKeterangan: number }; catatan: string }
  ) {
    setSaveError(null);
    setSaveNotice('Menyimpan...');
    if (saveTimerRef.current[studentId]) {
      window.clearTimeout(saveTimerRef.current[studentId]);
    }
    saveTimerRef.current[studentId] = window.setTimeout(() => {
      void onSaveStudentNotes(studentId, payload)
        .then(() => {
          setSaveNotice('Tersimpan ke database');
        })
        .catch((err) => {
          setSaveNotice(null);
          setSaveError(
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan catatan wali kelas ke database.'
          );
        });
    }, 350);
  }

  async function saveStudentNow(
    studentId: string,
    payload: { attendance: { sakit: number; izin: number; tanpaKeterangan: number }; catatan: string }
  ) {
    if (saveTimerRef.current[studentId]) {
      window.clearTimeout(saveTimerRef.current[studentId]);
      delete saveTimerRef.current[studentId];
    }
    setSaveError(null);
    setSaveNotice('Menyimpan...');
    setSavingNow(true);
    try {
      await onSaveStudentNotes(studentId, payload);
      setSaveNotice('Catatan Wali Kelas tersimpan');
    } catch (err) {
      setSaveNotice(null);
      setSaveError(
        err instanceof Error ? err.message : 'Gagal menyimpan catatan wali kelas ke database.'
      );
      throw err;
    } finally {
      setSavingNow(false);
    }
  }

  function handleNavigateClass(className: string, tab: WaliPortalTab) {
    setSelectedClass(className);
    const first = students.find(
      (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === className.trim().toLowerCase()
    );
    if (first) setSelectedStudentId(first.id);
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  const navItems: Array<{ id: WaliPortalTab; label: string; icon: typeof GraduationCap }> = [
    { id: 'asuhan', label: 'Kelas Asuhan', icon: LayoutGrid },
    { id: 'rekap', label: 'Rekap Nilai Kelas', icon: Users },
    { id: 'catatan', label: 'Catatan Wali Kelas', icon: ClipboardCheck },
    { id: 'cetak', label: 'Pratinjau & Cetak', icon: Printer },
  ];

  const managedClassesLabel =
    managedClasses.length > 0
      ? managedClasses.map((c) => `Kelas ${c}`).join(', ')
      : 'Belum ada kelas asuhan';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row print:block print:min-h-0 print:bg-white">
      {/* Sidebar */}
      <aside className="no-print lg:w-64 lg:shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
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
              <span className="text-[11px] text-slate-500 block">Portal Wali Kelas</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-md"
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        <nav className={`${mobileMenuOpen ? 'block' : 'hidden'} lg:block p-3 space-y-5 flex-1`}>
          {/* Supervised Class Highlight */}
          <div className="px-3 py-2.5 bg-blue-50/70 border border-blue-200 rounded-md space-y-1">
            <p className="text-[11px] font-medium text-blue-800">Kelas Asuhan Anda</p>
            <p className="text-sm font-semibold text-blue-950">
              {managedClasses.length > 0
                ? managedClasses.map((c) => `Kelas ${c}`).join(', ')
                : 'Belum Ditugaskan'}
            </p>
            <p className="text-[11px] text-blue-800 font-mono-num">
              {students.length} siswa terdaftar
            </p>
          </div>

          <div className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-50 text-blue-900'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-800' : 'text-slate-400'}`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="hidden lg:block p-4 border-t border-slate-200 text-xs text-slate-500 space-y-3">
          <div className="space-y-0.5">
            <p className="font-medium text-slate-800 truncate">{school.namaSekolah}</p>
            <p>
              Semester {school.semester} · {school.tahunPelajaran}
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium text-slate-800 truncate">{displayName}</p>
              <p className="text-[11px] font-mono-num text-slate-500 truncate">@{username}</p>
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
      <div className="flex-1 min-w-0 flex flex-col print:block">
        <header className="no-print bg-white border-b border-slate-200 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-semibold text-slate-900 truncate">
              {activeTab === 'asuhan' && `Informasi Kelas Asuhan — ${managedClassesLabel}`}
              {activeTab === 'rekap' && `Rekap Nilai ${managedClassesLabel}`}
              {activeTab === 'catatan' && `Kehadiran & Catatan Wali Kelas — ${managedClassesLabel}`}
              {activeTab === 'cetak' && `Pratinjau & Cetak Rapor — ${managedClassesLabel}`}
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Wali Kelas: {displayName}
              {nip ? ` · NIP ${nip}` : ''} · KKTP/KKM Acuan: {school.kkmDefault}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {saveNotice && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {saveNotice}
              </span>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
            {activeTab !== 'cetak' && managedClasses.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('cetak')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak Rapor Kelas
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 print:p-0 max-w-[1400px] w-full mx-auto">
          {saveError && (
            <div className="no-print mb-4 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
              {saveError}
            </div>
          )}
          {managedClasses.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                Akun Anda (@{username}) belum ditugaskan sebagai Wali Kelas untuk kelas mana pun.
              </p>
              <p className="text-xs text-slate-600">
                Hubungi Admin sekolah untuk menautkan akun ini pada kelas asuhan yang Anda ampu.
              </p>
            </div>
          ) : (
            <>
              {activeTab === 'asuhan' && (
                <div className="space-y-6">
                  {/* Primary Identity Card showing exact supervised class */}
                  <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-blue-800">
                        Status Penugasan Wali Kelas
                      </p>
                      <h2 className="font-display text-2xl font-bold text-slate-900">
                        Anda mengasuh {managedClassesLabel}
                      </h2>
                      <p className="text-xs text-slate-600">
                        {school.namaSekolah} · Fase {school.fase} · Semester {school.semester} ·
                        Tahun Pelajaran {school.tahunPelajaran}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveTab('rekap')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap shrink-0"
                      >
                        <Users className="w-3.5 h-3.5" />
                        Lihat Rekap Nilai
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('catatan')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        Catatan Wali Kelas
                      </button>
                    </div>
                  </div>

                  {/* Per-Class Cards / Table */}
                  <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Ringkasan Kelas Asuhan ({classCards.length} Kelas)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Data siswa, progres penilaian dari guru mata pelajaran, dan peringkat kelas.
                      </p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                            <th className="py-3 px-4">Kelas Asuhan</th>
                            <th className="py-3 px-4">Nama Wali Kelas</th>
                            <th className="py-3 px-4 text-right">Jumlah Siswa</th>
                            <th className="py-3 px-4 text-right">Siswa Memiliki Nilai</th>
                            <th className="py-3 px-4 text-right">Rata-rata Kelas</th>
                            <th className="py-3 px-4">Peringkat 1 Sementara</th>
                            <th className="py-3 px-4 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {classCards.map((card) => (
                            <tr key={card.className} className="hover:bg-slate-50/70">
                              <td className="py-3.5 px-4 font-semibold text-slate-900">
                                Kelas {card.className}
                              </td>
                              <td className="py-3.5 px-4 text-xs text-slate-700">
                                <span className="font-medium text-slate-900 block">
                                  {card.fullName}
                                </span>
                                {card.nip && (
                                  <span className="font-mono-num text-slate-500">
                                    NIP. {card.nip}
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono-num text-slate-700">
                                {card.studentCount} siswa
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono-num text-slate-700">
                                {card.scoredCount} / {card.studentCount}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-blue-900">
                                {formatScore(card.classAvg)}
                              </td>
                              <td className="py-3.5 px-4 text-xs text-slate-600">
                                {card.topStudent ? (
                                  <div>
                                    <span className="font-semibold text-slate-900 block">
                                      {card.topStudent.name}
                                    </span>
                                    <span className="font-mono-num text-slate-500">
                                      Akumulasi {card.topStudent.totalPoints.toFixed(2)} · Rata-rata{' '}
                                      {formatScore(card.topStudent.avg)}
                                    </span>
                                  </div>
                                ) : (
                                  '-'
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleNavigateClass(card.className, 'rekap')}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                                  >
                                    Rekap
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleNavigateClass(card.className, 'catatan')}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                                  >
                                    Catatan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleNavigateClass(card.className, 'cetak')}
                                    className="px-2.5 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 whitespace-nowrap shrink-0"
                                  >
                                    Cetak
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Full Per-Class Ranking Table by Single-Student Accumulated Score */}
                  {activeRankingClass && (
                    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <Award className="w-4 h-4 text-blue-800 mt-0.5 shrink-0" />
                          <div>
                            <h3 className="text-sm font-semibold text-slate-900">
                              Peringkat Kelas {activeRankingClass} (Akumulasi per 1 Nama Siswa)
                            </h3>
                            <p className="text-xs text-slate-500">
                              Akumulasi dihitung khusus untuk masing-masing 1 nama siswa dari jumlah
                              rerata mapelnya sendiri (bukan gabungan seluruh siswa sekelas).
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {managedClasses.length > 1 && (
                            <select
                              value={activeRankingClass}
                              onChange={(e) => {
                                setRankingClass(e.target.value);
                                setSelectedRankStudentId('');
                              }}
                              aria-label="Pilih Kelas Peringkat"
                              className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 shrink-0"
                            >
                              {managedClasses.map((cls) => (
                                <option key={cls} value={cls}>
                                  Kelas {cls}
                                </option>
                              ))}
                            </select>
                          )}

                          {rankedClassEntries.length > 0 && (
                            <select
                              value={focusedRankEntry?.student.id ?? ''}
                              onChange={(e) => setSelectedRankStudentId(e.target.value)}
                              aria-label="Cek Akumulasi 1 Nama Siswa"
                              className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[200px]"
                            >
                              {rankedClassEntries.map(({ student: s, overall, rank }) => (
                                <option key={s.id} value={s.id}>
                                  {overall.completedCount > 0 ? `#${rank} · ` : ''}
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>

                      {focusedRankEntry && (
                        <div className="px-5 py-3.5 bg-blue-50/50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
                                  ? `#${focusedRankEntry.rank} dari ${rankedClassEntries.length}`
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

                      {rankedClassEntries.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          Belum ada siswa terdaftar di Kelas {activeRankingClass}.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                                <th className="py-3 px-4 w-24 text-center">Peringkat</th>
                                <th className="py-3 px-4">Nama Siswa</th>
                                <th className="py-3 px-4">NIS / NISN</th>
                                <th className="py-3 px-4 text-right">Mapel Dinilai</th>
                                <th className="py-3 px-4 text-right">Akumulasi (1 Siswa)</th>
                                <th className="py-3 px-4 text-right">Rata-rata</th>
                                <th className="py-3 px-4 text-right">Aksi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {rankedClassEntries.map(({ student: st, overall, rank }) => {
                                const hasScore = overall.completedCount > 0;
                                const isTopThree = hasScore && rank <= 3;
                                const isFocused = focusedRankEntry?.student.id === st.id;
                                return (
                                  <tr
                                    key={st.id}
                                    className={`hover:bg-slate-50/70 ${
                                      isFocused ? 'bg-blue-50/30' : ''
                                    }`}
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
                                    <td className="py-3 px-4">
                                      <button
                                        type="button"
                                        onClick={() => setSelectedRankStudentId(st.id)}
                                        className="font-medium text-slate-900 hover:text-blue-800 text-left"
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
                                    <td className="py-3 px-4 text-right">
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedClass(activeRankingClass);
                                            setSelectedStudentId(st.id);
                                            setActiveTab('catatan');
                                          }}
                                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                                        >
                                          Catatan
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedClass(activeRankingClass);
                                            setSelectedStudentId(st.id);
                                            setActiveTab('cetak');
                                          }}
                                          className="px-2.5 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 whitespace-nowrap shrink-0"
                                        >
                                          Cetak
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'rekap' && (
                <ClassLedgerView
                  students={students}
                  subjects={subjects}
                  school={school}
                  selectedStudentId={activeStudent?.id ?? ''}
                  selectedClass={selectedClass}
                  availableClasses={managedClasses}
                  allowManageStudents={false}
                  hideAllClassesOption={managedClasses.length <= 1}
                  defaultSortByRank={true}
                  editButtonLabel="Detail & Catatan"
                  onSelectClass={setSelectedClass}
                  onSelectAndEdit={(id) => {
                    setSelectedStudentId(id);
                    setActiveTab('catatan');
                  }}
                  onSelectAndPrint={(id) => {
                    setSelectedStudentId(id);
                    setActiveTab('cetak');
                  }}
                  onAddStudent={() => {}}
                  onDeleteStudent={() => {}}
                />
              )}

              {activeTab === 'catatan' && activeStudent && (
                <WaliStudentDetailEditor
                  student={activeStudent}
                  classStudents={activeClassStudents}
                  managedClasses={managedClasses}
                  selectedClass={selectedClass}
                  subjects={subjects}
                  school={school}
                  perClassRankMap={perClassRankMap}
                  onSelectClass={(cls) => {
                    setSelectedClass(cls);
                    const first =
                      cls === 'ALL'
                        ? students[0]
                        : students.find(
                            (s) =>
                              (s.kelas || school.kelas || '').trim().toLowerCase() ===
                              cls.trim().toLowerCase()
                          );
                    if (first) setSelectedStudentId(first.id);
                  }}
                  onSelectStudent={setSelectedStudentId}
                  onPrintStudent={(id) => {
                    setSelectedStudentId(id);
                    setActiveTab('cetak');
                  }}
                  onSaveNotes={(payload) => scheduleStudentSave(activeStudent.id, payload)}
                  onSaveNow={(payload) => saveStudentNow(activeStudent.id, payload)}
                  isSavingNow={savingNow}
                />
              )}

              {activeTab === 'catatan' && !activeStudent && (
                <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    Belum ada siswa yang terdaftar pada kelas asuhan Anda.
                  </p>
                </div>
              )}

              {activeTab === 'cetak' && (
                <PrintPreviewView
                  students={students}
                  selectedStudentId={activeStudent?.id ?? ''}
                  school={effectiveSchoolForPrint}
                  subjects={subjects}
                  printOptions={localPrintOptions}
                  selectedClass={selectedClass}
                  availableClasses={managedClasses}
                  waliKelasAccounts={waliProfiles}
                  onSelectClass={setSelectedClass}
                  onSelectStudent={setSelectedStudentId}
                  onUpdatePrintOptions={setLocalPrintOptions}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

interface WaliStudentDetailEditorProps {
  student: Student;
  classStudents: Student[];
  managedClasses: string[];
  selectedClass: string;
  subjects: Subject[];
  school: SchoolConfig;
  perClassRankMap: Record<string, StudentClassRankInfo>;
  onSelectClass: (cls: string) => void;
  onSelectStudent: (id: string) => void;
  onPrintStudent: (id: string) => void;
  onSaveNotes: (payload: {
    attendance: { sakit: number; izin: number; tanpaKeterangan: number };
    catatan: string;
  }) => void;
  onSaveNow: (payload: {
    attendance: { sakit: number; izin: number; tanpaKeterangan: number };
    catatan: string;
  }) => Promise<void>;
  isSavingNow: boolean;
}

function WaliStudentDetailEditor({
  student,
  classStudents,
  managedClasses,
  selectedClass,
  subjects,
  school,
  perClassRankMap,
  onSelectClass,
  onSelectStudent,
  onPrintStudent,
  onSaveNotes,
  onSaveNow,
  isSavingNow,
}: WaliStudentDetailEditorProps) {
  const rankInfo = perClassRankMap[student.id];
  const [attendance, setAttendance] = useState(student.attendance);
  const [catatan, setCatatan] = useState(student.catatan);
  const [savedButton, setSavedButton] = useState(false);
  const lastStudentIdRef = useRef(student.id);

  useEffect(() => {
    if (lastStudentIdRef.current !== student.id) {
      lastStudentIdRef.current = student.id;
      setAttendance(student.attendance);
      setCatatan(student.catatan);
      setSavedButton(false);
    }
  }, [student.id, student.attendance, student.catatan]);

  const overall = calculateStudentOverallWithKkm(student, subjects, school.kkmDefault);
  const grouped = groupSubjects(subjects);
  let rowIndex = 0;

  function updateAttendanceField(field: 'sakit' | 'izin' | 'tanpaKeterangan', rawVal: string) {
    const num = Math.max(0, Math.min(365, Math.floor(Number(rawVal) || 0)));
    const nextAtt = { ...attendance, [field]: num };
    setAttendance(nextAtt);
    onSaveNotes({ attendance: nextAtt, catatan });
  }

  function updateCatatanText(nextText: string) {
    setSavedButton(false);
    setCatatan(nextText);
    onSaveNotes({ attendance, catatan: nextText });
  }

  function handleAutoNote() {
    setSavedButton(false);
    const totalAbsence = attendance.sakit + attendance.izin + attendance.tanpaKeterangan;
    const suggestion = suggestWaliKelasNote(overall.average, totalAbsence);
    setCatatan(suggestion);
    onSaveNotes({ attendance, catatan: suggestion });
  }

  async function handleSaveNowClick() {
    setSavedButton(false);
    await onSaveNow({ attendance, catatan });
    setSavedButton(true);
    window.setTimeout(() => {
      setSavedButton(false);
    }, 2500);
  }

  return (
    <div className="space-y-6">
      {/* Top Switcher */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {managedClasses.length > 1 && (
            <select
              value={selectedClass}
              onChange={(e) => onSelectClass(e.target.value)}
              aria-label="Filter Kelas Asuhan"
              className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            >
              <option value="ALL">Semua Kelas Asuhan</option>
              {managedClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>
          )}

          <select
            value={student.id}
            onChange={(e) => onSelectStudent(e.target.value)}
            aria-label="Pilih Siswa"
            className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[240px]"
          >
            {(classStudents.length > 0 ? classStudents : [student]).map((s) => {
              const sRank = perClassRankMap[s.id];
              return (
                <option key={s.id} value={s.id}>
                  {sRank && sRank.completedCount > 0 ? `#${sRank.rank} · ` : ''}
                  {s.name} ({s.kelas} · {s.nis})
                </option>
              );
            })}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <div>
            <p className="text-xs text-slate-500">Peringkat Kelas</p>
            <p className="text-xl font-semibold text-blue-900 font-mono-num">
              {rankInfo && rankInfo.completedCount > 0
                ? `#${rankInfo.rank} / ${rankInfo.classSize}`
                : '-'}
            </p>
          </div>
          <div className="h-8 w-px bg-slate-200 hidden sm:block" />
          <div>
            <p className="text-xs text-slate-500">Akumulasi Nilai</p>
            <p className="text-sm font-semibold text-slate-800 font-mono-num">
              {overall.completedCount > 0 ? overall.totalPoints.toFixed(2) : '-'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Rata-rata Akhir</p>
            <p className="text-sm font-semibold text-slate-800 font-mono-num">
              {formatScore(overall.average)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Mapel Dinilai</p>
            <p className="text-sm font-semibold text-slate-800 font-mono-num">
              {overall.completedCount} / {overall.totalSubjects}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onPrintStudent(student.id)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Pratinjau &amp; Cetak Rapor
          </button>
        </div>
      </div>

      {/* Attendance & Catatan Wali Kelas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Ketidakhadiran (Hari)</h3>
            <p className="text-xs text-slate-500">
              {student.name} · Kelas {student.kelas}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Sakit</label>
              <input
                type="number"
                min={0}
                max={365}
                value={attendance.sakit}
                onChange={(e) => updateAttendanceField('sakit', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Izin</label>
              <input
                type="number"
                min={0}
                max={365}
                value={attendance.izin}
                onChange={(e) => updateAttendanceField('izin', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Alfa</label>
              <input
                type="number"
                min={0}
                max={365}
                value={attendance.tanpaKeterangan}
                onChange={(e) => updateAttendanceField('tanpaKeterangan', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Catatan Wali Kelas</h3>
              <p className="text-xs text-slate-500">
                Ditampilkan pada kotak Catatan Wali Kelas di lembar laporan cetak.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAutoNote}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-700" />
              Buat Saran Catatan
            </button>
          </div>
          <textarea
            rows={3}
            maxLength={500}
            value={catatan}
            onChange={(e) => updateCatatanText(e.target.value)}
            placeholder="Tulis catatan motivasi atau evaluasi untuk siswa..."
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
          />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="font-mono-num">{catatan.length}/500 karakter</span>
              {savedButton && (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Catatan Wali Kelas tersimpan
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleSaveNowClick()}
              disabled={isSavingNow}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                savedButton
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-blue-800 text-white hover:bg-blue-900'
              }`}
            >
              {savedButton ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              {isSavingNow
                ? 'Menyimpan...'
                : savedButton
                  ? 'Catatan Tersimpan'
                  : 'Simpan Catatan Wali Kelas'}
            </button>
          </div>
        </div>
      </div>

      {/* Read-Only Subject Grades Summary */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Pantauan Nilai dari Guru Mata Pelajaran
            </h3>
            <p className="text-xs text-slate-500">
              Nilai sumatif dikelola oleh masing-masing Guru Mata Pelajaran.
            </p>
          </div>
          <span className="text-xs text-slate-500 font-mono-num">
            KKTP / KKM: {school.kkmDefault}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4 w-12 text-center">No</th>
                <th className="py-2.5 px-4 min-w-[230px]">Mata Pelajaran</th>
                <th className="py-2.5 px-4 w-32 text-right">Rerata Nilai</th>
                <th className="py-2.5 px-4">Rincian Nilai Sumatif</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {grouped.map((grp) => (
                <Fragment key={grp.group}>
                  <tr className="bg-slate-50/70">
                    <td
                      colSpan={4}
                      className="py-2 px-4 text-xs font-semibold text-slate-800 border-b border-slate-200"
                    >
                      {grp.group}
                    </td>
                  </tr>
                  {grp.items.map((subj) => {
                    rowIndex += 1;
                    const scores = student.scores[subj.id] ?? [];
                    const avg = calculateSubjectAverage(scores);
                    const belowKkm = avg !== null && Number(avg.toFixed(2)) < school.kkmDefault;

                    return (
                      <tr key={subj.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-4 text-center font-mono-num text-xs text-slate-500">
                          {rowIndex}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{subj.name}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                          <span
                            className={
                              avg === null
                                ? 'text-slate-400'
                                : belowKkm
                                  ? 'text-red-700'
                                  : 'text-slate-900'
                            }
                          >
                            {formatScore(avg)}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">
                          {formatSumatifDetails(scores)}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                <td colSpan={2} className="py-3 px-4 text-xs sm:text-sm text-slate-900">
                  Akumulasi &amp; Rata-rata {student.name} ({overall.completedCount} Mapel)
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-sm text-blue-900">
                  {formatScore(overall.average)}
                </td>
                <td className="py-3 px-4 text-xs font-normal text-slate-600">
                  Akumulasi nilai 1 siswa: <span className="font-mono-num font-semibold text-slate-900">{overall.totalPoints.toFixed(2)}</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
