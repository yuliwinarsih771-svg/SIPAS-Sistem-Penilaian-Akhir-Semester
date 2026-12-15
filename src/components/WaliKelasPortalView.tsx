import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  LayoutGrid,
  LogOut,
  Menu,
  Printer,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { PrintOptions, SchoolConfig, Student, Subject, WaliKelasAccount } from '../types/sas';
import {
  calculateStudentOverallWithKkm,
  calculateSubjectAverage,
  formatScore,
  formatSumatifDetails,
  groupSubjects,
  suggestWaliKelasNote,
} from '../utils/calculations';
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

  const classCards = useMemo(() => {
    return managedClasses.map((cls) => {
      const classStudents = students.filter(
        (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === cls.trim().toLowerCase()
      );
      const profile = waliProfiles.find(
        (w) => w.className.trim().toLowerCase() === cls.trim().toLowerCase()
      );
      const validAvgs = classStudents
        .map((st) => ({
          name: st.name,
          avg: calculateStudentOverallWithKkm(st, subjects, school.kkmDefault).average,
        }))
        .filter((x): x is { name: string; avg: number } => x.avg !== null);

      const classAvg =
        validAvgs.length > 0
          ? validAvgs.reduce((acc, x) => acc + x.avg, 0) / validAvgs.length
          : null;

      const topStudent =
        validAvgs.length > 0 ? [...validAvgs].sort((a, b) => b.avg - a.avg)[0] : null;

      return {
        className: cls,
        fullName: profile?.fullName || displayName,
        nip: profile?.nip || nip || '',
        studentCount: classStudents.length,
        scoredCount: validAvgs.length,
        classAvg,
        topStudent,
      };
    });
  }, [managedClasses, students, waliProfiles, subjects, school.kelas, school.kkmDefault, displayName, nip]);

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
    setSaveNotice('Menyimpan...');
    if (saveTimerRef.current[studentId]) {
      window.clearTimeout(saveTimerRef.current[studentId]);
    }
    saveTimerRef.current[studentId] = window.setTimeout(() => {
      void onSaveStudentNotes(studentId, payload).then(() => {
        setSaveNotice('Tersimpan ke database');
      });
    }, 350);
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="no-print lg:w-64 lg:shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-blue-800 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="font-display font-bold text-base tracking-tight text-slate-900 block leading-tight">
                RaporSAS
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
      <div className="flex-1 min-w-0 flex flex-col">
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
                                {card.topStudent
                                  ? `${card.topStudent.name} (${formatScore(card.topStudent.avg)})`
                                  : '-'}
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
  onSelectClass: (cls: string) => void;
  onSelectStudent: (id: string) => void;
  onPrintStudent: (id: string) => void;
  onSaveNotes: (payload: {
    attendance: { sakit: number; izin: number; tanpaKeterangan: number };
    catatan: string;
  }) => void;
}

function WaliStudentDetailEditor({
  student,
  classStudents,
  managedClasses,
  selectedClass,
  subjects,
  school,
  onSelectClass,
  onSelectStudent,
  onPrintStudent,
  onSaveNotes,
}: WaliStudentDetailEditorProps) {
  const [attendance, setAttendance] = useState(student.attendance);
  const [catatan, setCatatan] = useState(student.catatan);
  const lastStudentIdRef = useRef(student.id);

  useEffect(() => {
    if (lastStudentIdRef.current !== student.id) {
      lastStudentIdRef.current = student.id;
      setAttendance(student.attendance);
      setCatatan(student.catatan);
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
    setCatatan(nextText);
    onSaveNotes({ attendance, catatan: nextText });
  }

  function handleAutoNote() {
    const totalAbsence = attendance.sakit + attendance.izin + attendance.tanpaKeterangan;
    const suggestion = suggestWaliKelasNote(overall.average, totalAbsence);
    setCatatan(suggestion);
    onSaveNotes({ attendance, catatan: suggestion });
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
            {(classStudents.length > 0 ? classStudents : [student]).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.kelas} · {s.nis})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <div>
            <p className="text-xs text-slate-500">Rata-rata Akhir</p>
            <p className="text-xl font-semibold text-blue-900 font-mono-num">
              {formatScore(overall.average)}
            </p>
          </div>
          <div className="h-8 w-px bg-slate-200 hidden sm:block" />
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
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Catatan Wali Kelas</h3>
              <p className="text-xs text-slate-500">
                Ditampilkan pada kotak Catatan Wali Kelas di lembar laporan cetak.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAutoNote}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-700" />
              Buat Saran Catatan
            </button>
          </div>
          <textarea
            rows={3}
            value={catatan}
            onChange={(e) => updateCatatanText(e.target.value)}
            placeholder="Tulis catatan motivasi atau evaluasi untuk siswa..."
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
          />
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
          </table>
        </div>
      </div>
    </div>
  );
}
