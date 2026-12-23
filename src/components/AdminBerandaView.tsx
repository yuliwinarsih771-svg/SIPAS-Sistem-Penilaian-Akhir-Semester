import { useMemo, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileUp,
  GraduationCap,
  IdCard,
  KeyRound,
  Layers,
  LayoutGrid,
  Pencil,
  Printer,
  RefreshCw,
  Settings,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { ActiveTab, AuthUser, GoogleSheetLinkConfig, SchoolConfig, Student, Subject } from '../types/sas';
import { AppBrandLogo } from './AppBrandLogo';

interface AdminBerandaViewProps {
  appName: string;
  school: SchoolConfig;
  students: Student[];
  subjects: Subject[];
  selectedClass: string;
  selectedStudent: Student | null;
  authUser: AuthUser;
  syncingAllDb: boolean;
  isCloudMode: boolean;
  googleSheetConfig: GoogleSheetLinkConfig | null;
  appsScriptAutoSync?: boolean;
  onSelectStudent: (studentId: string) => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onEditStudent: (studentId: string) => void;
  onPrintStudent: (studentId: string) => void;
  onAddNewStudent: () => void;
  onSyncNow: () => void;
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'SW';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function countFilledSubjects(student: Student): number {
  const ids = new Set<string>();
  Object.entries(student.scores ?? {}).forEach(([subjId, arr]) => {
    if (Array.isArray(arr) && arr.length > 0) ids.add(subjId);
  });
  Object.entries(student.finalScores ?? {}).forEach(([subjId, val]) => {
    if (typeof val === 'number' && Number.isFinite(val)) ids.add(subjId);
  });
  Object.entries(student.competencyNotes ?? {}).forEach(([subjId, note]) => {
    if (typeof note === 'string' && note.trim().length > 0) ids.add(subjId);
  });
  if (ids.size > 0) return ids.size;
  return student.enrolledSubjectIds?.length ?? 0;
}

export function AdminBerandaView({
  appName,
  school,
  students,
  subjects,
  selectedClass,
  selectedStudent,
  authUser,
  syncingAllDb,
  isCloudMode,
  googleSheetConfig,
  appsScriptAutoSync = false,
  onSelectStudent,
  onNavigateTab,
  onEditStudent,
  onPrintStudent,
  onAddNewStudent,
  onSyncNow,
}: AdminBerandaViewProps) {
  const menuScrollRef = useRef<HTMLDivElement>(null);

  const filteredStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    const key = selectedClass.trim().toLowerCase();
    return students.filter((s) => (s.kelas || school.kelas || '').trim().toLowerCase() === key);
  }, [students, selectedClass, school.kelas]);

  const featuredStudent =
    (selectedStudent && filteredStudents.some((s) => s.id === selectedStudent.id)
      ? selectedStudent
      : filteredStudents[0]) ?? null;

  const cardDisplayName = featuredStudent?.name || authUser.displayName || 'ADMINISTRATOR';
  const cardSubLabel = featuredStudent
    ? featuredStudent.namaSekolah || school.namaSekolah
    : school.namaSekolah;
  const cardCodeLabel = featuredStudent ? 'NISN / NIS' : 'AKUN';
  const cardCodeValue = featuredStudent
    ? featuredStudent.nisn || featuredStudent.nis || '-'
    : authUser.email || `@${authUser.username}`;
  const cardClassValue = featuredStudent
    ? featuredStudent.kelas || school.kelas || '-'
    : selectedClass === 'ALL'
      ? 'Semua Kelas'
      : selectedClass;

  const quickMenuItems: Array<{
    id: string;
    label: string;
    icon: typeof Users;
    active?: boolean;
    spin?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'rapor_cetak',
      label: 'Rapor',
      icon: Eye,
      onClick: () => onNavigateTab('cetak'),
    },
    {
      id: 'input_rapor',
      label: 'Input',
      icon: FilePlus2,
      onClick: () => onNavigateTab('input_rapor'),
    },
    {
      id: 'siswa_baru',
      label: 'Siswa Baru',
      icon: UserPlus,
      onClick: onAddNewStudent,
    },
    {
      id: 'rekap',
      label: 'Rekap',
      icon: Users,
      onClick: () => onNavigateTab('rekap'),
    },
    {
      id: 'edit_rapor',
      label: 'Edit Rapor',
      icon: ClipboardCheck,
      onClick: () => onNavigateTab('rapor'),
    },
    {
      id: 'import',
      label: 'Import',
      icon: FileUp,
      onClick: () => onNavigateTab('import'),
    },
    {
      id: 'gabung',
      label: 'Gabung',
      icon: Layers,
      onClick: () => onNavigateTab('gabung'),
    },
    {
      id: 'cetak',
      label: 'Cetak',
      icon: Printer,
      onClick: () => onNavigateTab('cetak'),
    },
    {
      id: 'kelas',
      label: 'Kelas',
      icon: GraduationCap,
      onClick: () => onNavigateTab('kelas'),
    },
    {
      id: 'guru',
      label: 'Guru',
      icon: UserCog,
      onClick: () => onNavigateTab('guru'),
    },
    {
      id: 'walikelas',
      label: 'Wali Kelas',
      icon: ShieldCheck,
      onClick: () => onNavigateTab('walikelas'),
    },
    {
      id: 'akun_input',
      label: 'Akun Rapor',
      icon: KeyRound,
      onClick: () => onNavigateTab('akun_input_rapor'),
    },
    {
      id: 'input_sumatif',
      label: 'Sumatif',
      icon: UserCheck,
      onClick: () => onNavigateTab('siswa'),
    },
    {
      id: 'sinkron',
      label: 'Sinkron',
      icon: RefreshCw,
      spin: syncingAllDb,
      onClick: onSyncNow,
    },
    {
      id: 'profil',
      label: 'Profil',
      icon: IdCard,
      onClick: () => onNavigateTab('profil'),
    },
    {
      id: 'pengaturan',
      label: 'Pengaturan',
      icon: Settings,
      onClick: () => onNavigateTab('pengaturan'),
    },
  ];

  function scrollQuickMenu(direction: -1 | 1) {
    if (!menuScrollRef.current) return;
    menuScrollRef.current.scrollBy({
      left: direction * 280,
      behavior: 'smooth',
    });
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Left Floating Royal-Navy Student / School ID Card */}
      <div className="order-1 lg:order-1 lg:col-span-6 relative z-10 rounded-2xl overflow-hidden border border-white/15 shadow-2xl shadow-black/40 bg-gradient-to-br from-[#0F2B70] via-[#13388F] to-[#0B1E4F] flex flex-col">
        <div className="px-4 sm:px-5 pt-3.5 pb-2.5 flex items-center justify-between gap-2 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <AppBrandLogo
              appName={appName}
              logoUrl={school.appLogoUrl}
              logoPreset={school.appLogoPreset}
              logoColor={school.appLogoColor}
              size="sm"
            />
            <span className="text-[11px] font-semibold text-blue-100 truncate">
              {school.namaSekolah}
            </span>
          </div>
          <span className="px-2 py-0.5 rounded bg-white/10 border border-white/15 text-[10px] font-bold tracking-wide text-amber-300 whitespace-nowrap shrink-0">
            {appName}
          </span>
        </div>

        <div className="px-4 sm:px-5 py-4 flex items-center gap-3.5 sm:gap-4 flex-1">
          <div className="relative w-[84px] h-[100px] sm:w-[98px] sm:h-[116px] rounded-xl bg-white text-[#0B33A8] flex flex-col items-center justify-center shadow-inner shrink-0 border-2 border-white/90">
            <span className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-none">
              {getInitials(cardDisplayName)}
            </span>
            <span className="mt-1.5 text-[9px] font-bold tracking-wider text-slate-600 uppercase">
              {featuredStudent ? 'SISWA' : 'ADMIN'}
            </span>
            <div className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-lg bg-[#0D4BE1] text-white flex items-center justify-center shadow-md border border-white">
              <GraduationCap className="w-3.5 h-3.5" />
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            <div>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white leading-snug line-clamp-2 uppercase">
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
                <p className="text-xs font-bold text-white tabular-nums truncate">
                  {school.semester} · {school.tahunPelajaran}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/80">
                  TERCATAT
                </p>
                <p className="text-xs font-bold text-amber-300 tabular-nums truncate">
                  {students.length} Siswa
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white text-slate-900 px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">
              {school.namaSekolah}
            </p>
            <p className="text-[10px] text-slate-600 truncate">
              {school.alamatSekolah || `Tahun Pelajaran ${school.tahunPelajaran}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('kelas')}
            title="Buka Menu Kelas"
            aria-label="Buka Menu Kelas"
            className="w-8 h-8 rounded-full bg-blue-50 border border-blue-200 hover:bg-blue-100 flex items-center justify-center text-[#0D4BE1] shrink-0 transition-colors cursor-pointer"
          >
            <GraduationCap className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Right Crisp White Action Card */}
      <div className="order-3 lg:order-2 lg:col-span-6 rounded-2xl bg-gradient-to-br from-white via-[#F4F8FF] to-[#E5EFFF] text-slate-900 border border-blue-200/80 shadow-xl p-5 flex flex-col justify-between gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0 flex-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0B33A8]">
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>
                {appsScriptAutoSync
                  ? 'Google Sheets Auto-Sync Aktif'
                  : googleSheetConfig
                    ? 'Google Sheets Terhubung'
                    : isCloudMode
                      ? 'Tersinkron Database Cloud'
                      : 'Mode Penyimpanan Lokal'}
              </span>
            </p>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#0B33A8] leading-tight">
              Siap Kelola &amp; Cetak Rapor
            </h2>
            <p className="text-xs text-slate-700 leading-relaxed">
              <span className="font-semibold tabular-nums">
                {filteredStudents.length} siswa
              </span>{' '}
              dan{' '}
              <span className="font-semibold tabular-nums">
                {subjects.length} mata pelajaran
              </span>{' '}
              tercatat aktif. Kelola nilai sumatif, rapor akhir semester, atau cetak langsung sesuai
              ukuran kertas A4 / F4.
            </p>
          </div>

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

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={syncingAllDb}
            onClick={onSyncNow}
            className="flex-1 min-w-[150px] min-h-[44px] px-3.5 rounded-xl bg-white border border-blue-200 text-slate-900 hover:bg-blue-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-[#0D4BE1] ${syncingAllDb ? 'animate-spin' : ''}`} />
            {syncingAllDb ? 'Menyinkronkan...' : 'Sinkronkan Database'}
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('cetak')}
            className="flex-1 min-w-[150px] min-h-[44px] px-3.5 rounded-xl bg-[#0D4BE1] hover:bg-[#0B33A8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Pratinjau &amp; Cetak
          </button>
        </div>
      </div>

      {/* Semua Menu Horizontal Icon Dock */}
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
              className="w-9 h-9 rounded-full bg-white/10 border border-white/15 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollQuickMenu(1)}
              aria-label="Geser menu ke kanan"
              className="w-9 h-9 rounded-full bg-white/10 border border-white/15 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-[#131C2E] border border-white/10 p-2 sm:p-3 shadow-lg">
          <div
            ref={menuScrollRef}
            className="flex items-stretch gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {quickMenuItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={`min-w-[88px] sm:min-w-[104px] flex-1 min-h-[74px] px-2 py-2 rounded-xl flex flex-col items-center justify-center gap-1.5 transition active:scale-95 shrink-0 cursor-pointer ${
                    item.active
                      ? 'bg-[#1D4ED8]/30 border border-blue-400/50 text-white'
                      : 'hover:bg-white/10 border border-transparent text-slate-200'
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      item.active ? 'bg-[#1D4ED8] text-white' : 'bg-white/10 text-blue-200'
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

      {/* Daftar Siswa Dark Card */}
      <section className="order-4 lg:order-4 lg:col-span-12 rounded-2xl bg-[#131C2E] border border-white/10 overflow-hidden shadow-lg">
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white truncate">
              Daftar Siswa {selectedClass === 'ALL' ? '' : `Kelas ${selectedClass}`}
            </h3>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {filteredStudents.length} siswa ditampilkan
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateTab('rekap')}
              className="hidden sm:inline-flex min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-100 text-xs font-semibold items-center gap-1.5 whitespace-nowrap transition cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              Semua Rekap
            </button>
            <button
              type="button"
              onClick={onAddNewStudent}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Siswa Baru
            </button>
          </div>
        </div>

        {filteredStudents.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm font-medium text-slate-200">
              Belum ada siswa pada filter kelas ini.
            </p>
            <button
              type="button"
              onClick={onAddNewStudent}
              className="min-h-[44px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Tambah Data Siswa
            </button>
          </div>
        ) : (
          <>
            <div className="divide-y divide-white/10">
              {filteredStudents.slice(0, 10).map((st) => {
                const isFocused = featuredStudent?.id === st.id;
                const filledCount = countFilledSubjects(st);
                return (
                  <div
                    key={st.id}
                    className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-3 transition ${
                      isFocused ? 'bg-blue-500/15' : 'hover:bg-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectStudent(st.id)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span
                        className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 ${
                          isFocused ? 'bg-[#1D4ED8] text-white' : 'bg-white/10 text-blue-200'
                        }`}
                      >
                        {getInitials(st.name)}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-white truncate uppercase">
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
                        onClick={() => onEditStudent(st.id)}
                        aria-label={`Edit ${st.name}`}
                        title="Edit Nilai & Rapor"
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-slate-100 flex items-center justify-center transition cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintStudent(st.id)}
                        className="min-h-[40px] px-3 rounded-xl bg-white/15 hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Rapor
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredStudents.length > 10 && (
              <div className="px-4 sm:px-5 py-3 border-t border-white/10 flex justify-center">
                <button
                  type="button"
                  onClick={() => onNavigateTab('rekap')}
                  className="min-h-[38px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-blue-200 transition cursor-pointer"
                >
                  Lihat Semua Daftar &amp; Rekap ({filteredStudents.length} siswa)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
