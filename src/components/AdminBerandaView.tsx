import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileDown,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  IdCard,
  KeyRound,
  Layers,
  MapPin,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SquarePen,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ActiveTab, AuthUser, GoogleSheetLinkConfig, SchoolConfig, Student, Subject } from '../types/sas';
import {
  AcademicPeriod,
  makeAcademicPeriodKey,
  parseAcademicPeriodValue,
} from '../utils/semesterFilter';
import { AppBrandLogo } from './AppBrandLogo';

interface AdminBerandaViewProps {
  appName: string;
  school: SchoolConfig;
  students: Student[];
  subjects: Subject[];
  availableClasses?: string[];
  selectedClass: string;
  selectedStudent: Student | null;
  authUser: AuthUser;
  syncingAllDb: boolean;
  isCloudMode: boolean;
  googleSheetConfig: GoogleSheetLinkConfig | null;
  appsScriptAutoSync?: boolean;
  inputRaporAccountCount?: number;
  inputRaporEntryCount?: number;
  activeSemester?: string;
  activeTahunPelajaran?: string;
  availableSemesters?: string[];
  availableAcademicPeriods?: AcademicPeriod[];
  onChangeSemester?: (nextSemester: string) => void;
  onChangeAcademicPeriod?: (nextSemester: string, nextTahunPelajaran: string) => void;
  searchTriggerNonce?: number;
  onSelectClass?: (className: string) => void;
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

function splitBrandDisplay(appName: string): { shortTitle: string; subtitle: string } {
  const trimmed = appName.trim();
  const match = trimmed.match(/^([^-–:]+)\s*[-–:]\s*(.+)$/);
  if (match && match[1].trim() && match[2].trim()) {
    return { shortTitle: match[1].trim(), subtitle: match[2].trim() };
  }
  return { shortTitle: trimmed || 'RaporSAS', subtitle: 'Sistem Penilaian Akhir Semester' };
}

interface QuickTile {
  id: string;
  label: string;
  icon: typeof Users;
  tileBg: string;
  spin?: boolean;
  onClick: () => void;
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
  activeSemester,
  activeTahunPelajaran,
  availableSemesters = ['1', '2'],
  availableAcademicPeriods = [],
  onChangeSemester,
  onChangeAcademicPeriod,
  searchTriggerNonce = 0,
  onSelectStudent,
  onNavigateTab,
  onEditStudent,
  onPrintStudent,
  onAddNewStudent,
  onSyncNow,
}: AdminBerandaViewProps) {
  const [showMoreMenus, setShowMoreMenus] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const studentListSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!searchTriggerNonce) return;
    setSearchOpen(true);
    window.setTimeout(() => {
      studentListSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      searchInputRef.current?.focus();
    }, 80);
  }, [searchTriggerNonce]);

  const { shortTitle, subtitle } = splitBrandDisplay(appName);

  const classFilteredStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    const key = selectedClass.trim().toLowerCase();
    return students.filter((s) => (s.kelas || school.kelas || '').trim().toLowerCase() === key);
  }, [students, selectedClass, school.kelas]);

  const displayedStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return classFilteredStudents;
    return classFilteredStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.nis ?? '').toLowerCase().includes(q) ||
        (s.nisn ?? '').toLowerCase().includes(q) ||
        (s.kelas ?? '').toLowerCase().includes(q)
    );
  }, [classFilteredStudents, searchQuery]);

  const featuredStudent =
    (selectedStudent && classFilteredStudents.some((s) => s.id === selectedStudent.id)
      ? selectedStudent
      : classFilteredStudents[0]) ?? null;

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

  const primaryTiles: QuickTile[] = [
    {
      id: 'rapor_cetak',
      label: 'Rapor',
      icon: FileText,
      tileBg: 'bg-gradient-to-br from-[#3B82F6] to-[#1D4ED8] shadow-blue-500/25',
      onClick: () => onNavigateTab('cetak'),
    },
    {
      id: 'input_rapor',
      label: 'Input',
      icon: SquarePen,
      tileBg: 'bg-gradient-to-br from-[#A855F7] to-[#7C3AED] shadow-purple-500/25',
      onClick: () => onNavigateTab('input_rapor'),
    },
    {
      id: 'siswa_baru',
      label: 'Siswa Baru',
      icon: UserPlus,
      tileBg: 'bg-gradient-to-br from-[#34D399] to-[#059669] shadow-emerald-500/25',
      onClick: onAddNewStudent,
    },
    {
      id: 'rekap',
      label: 'Rekap',
      icon: BarChart3,
      tileBg: 'bg-gradient-to-br from-[#FB923C] to-[#EA580C] shadow-orange-500/25',
      onClick: () => onNavigateTab('rekap'),
    },
    {
      id: 'edit_rapor',
      label: 'Edit Rapor',
      icon: ClipboardCheck,
      tileBg: 'bg-gradient-to-br from-[#2DD4BF] to-[#0D9488] shadow-teal-500/25',
      onClick: () => onNavigateTab('rapor'),
    },
    {
      id: 'import',
      label: 'Import',
      icon: FileDown,
      tileBg: 'bg-gradient-to-br from-[#6366F1] to-[#4338CA] shadow-indigo-500/25',
      onClick: () => onNavigateTab('import'),
    },
  ];

  const extraTiles: QuickTile[] = [
    {
      id: 'erapor_k13',
      label: 'eRapor K13',
      icon: BookOpenCheck,
      tileBg: 'bg-gradient-to-br from-[#E11D48] to-[#9F1239] shadow-rose-500/20',
      onClick: () => onNavigateTab('erapor_k13'),
    },
    {
      id: 'gabung',
      label: 'Gabung',
      icon: Layers,
      tileBg: 'bg-gradient-to-br from-[#0EA5E9] to-[#0284C7] shadow-sky-500/20',
      onClick: () => onNavigateTab('gabung'),
    },
    {
      id: 'cetak',
      label: 'Cetak',
      icon: Printer,
      tileBg: 'bg-gradient-to-br from-[#2563EB] to-[#1E40AF] shadow-blue-500/20',
      onClick: () => onNavigateTab('cetak'),
    },
    {
      id: 'kelas',
      label: 'Kelas',
      icon: GraduationCap,
      tileBg: 'bg-gradient-to-br from-[#10B981] to-[#047857] shadow-emerald-500/20',
      onClick: () => onNavigateTab('kelas'),
    },
    {
      id: 'guru',
      label: 'Guru',
      icon: UserCog,
      tileBg: 'bg-gradient-to-br from-[#8B5CF6] to-[#6D28D9] shadow-violet-500/20',
      onClick: () => onNavigateTab('guru'),
    },
    {
      id: 'walikelas',
      label: 'Wali Kelas',
      icon: ShieldCheck,
      tileBg: 'bg-gradient-to-br from-[#F59E0B] to-[#D97706] shadow-amber-500/20',
      onClick: () => onNavigateTab('walikelas'),
    },
    {
      id: 'akun_input',
      label: 'Akun Rapor',
      icon: KeyRound,
      tileBg: 'bg-gradient-to-br from-[#EC4899] to-[#BE185D] shadow-pink-500/20',
      onClick: () => onNavigateTab('akun_input_rapor'),
    },
    {
      id: 'input_sumatif',
      label: 'Sumatif',
      icon: UserCheck,
      tileBg: 'bg-gradient-to-br from-[#14B8A6] to-[#0F766E] shadow-teal-500/20',
      onClick: () => onNavigateTab('siswa'),
    },
    {
      id: 'sinkron',
      label: 'Sinkron',
      icon: RefreshCw,
      tileBg: 'bg-gradient-to-br from-[#3B82F6] to-[#0284C7] shadow-blue-500/20',
      spin: syncingAllDb,
      onClick: onSyncNow,
    },
    {
      id: 'profil',
      label: 'Profil',
      icon: IdCard,
      tileBg: 'bg-gradient-to-br from-[#64748B] to-[#334155] shadow-slate-500/20',
      onClick: () => onNavigateTab('profil'),
    },
    {
      id: 'pengaturan',
      label: 'Pengaturan',
      icon: Settings,
      tileBg: 'bg-gradient-to-br from-[#475569] to-[#1E293B] shadow-slate-600/20',
      onClick: () => onNavigateTab('pengaturan'),
    },
  ];

  const syncStatusLabel = appsScriptAutoSync
    ? 'Google Sheets Auto-Sync Aktif'
    : googleSheetConfig
      ? 'Google Sheets Terhubung'
      : isCloudMode
        ? 'Tersinkron Database Cloud'
        : 'Mode Penyimpanan Lokal';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Floating Smoked-Glass Student / School ID Card */}
      <div className="order-1 lg:order-1 lg:col-span-6 relative z-10 rounded-[24px] overflow-hidden border border-white/25 shadow-[0_18px_40px_rgba(15,23,42,0.28)] flex flex-col text-white bg-[radial-gradient(circle_at_92%_10%,rgba(251,191,36,0.20)_0%,rgba(30,58,95,0)_44%),linear-gradient(135deg,#1E3E62_0%,#152642_55%,#0E1A33_100%)]">
        {/* Card Header */}
        <div className="px-4 sm:px-5 pt-3.5 pb-3 flex items-center gap-3 border-b border-white/10">
          <div className="shrink-0 drop-shadow-sm">
            <AppBrandLogo
              appName={shortTitle}
              logoUrl={school.appLogoUrl}
              logoPreset={school.appLogoPreset}
              logoColor={school.appLogoColor}
              size="md"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-[13px] font-bold tracking-wide text-white truncate uppercase">
              {school.namaSekolah}
            </p>
            <p className="text-[11px] text-blue-100/80 truncate">
              {shortTitle} - {subtitle}
            </p>
          </div>
        </div>

        {/* Card Main Content */}
        <div className="px-4 sm:px-5 py-4 flex items-center gap-3.5 sm:gap-5 flex-1">
          {/* Student Initials Card */}
          <div className="relative w-[86px] h-[106px] sm:w-[100px] sm:h-[120px] rounded-2xl bg-gradient-to-b from-[#F4F7FC] to-[#DCE4EE] text-[#172A4D] flex flex-col items-center justify-center shadow-lg shrink-0 border border-white/80">
            <span className="font-display text-3xl sm:text-[34px] font-extrabold tracking-tight leading-none">
              {getInitials(cardDisplayName)}
            </span>
            <span className="mt-1.5 text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
              {featuredStudent ? 'SISWA' : 'ADMIN'}
            </span>
            <div className="absolute -bottom-2 -right-2 w-7 h-7 rounded-full bg-gradient-to-br from-[#3B82F6] to-[#1D4ED8] text-white flex items-center justify-center shadow-md ring-2 ring-amber-300/90">
              <GraduationCap className="w-3.5 h-3.5" />
            </div>
          </div>

          {/* Student Details */}
          <div className="min-w-0 flex-1 space-y-2.5">
            <div>
              <h2 className="font-display text-[17px] sm:text-xl font-extrabold text-white leading-snug line-clamp-2 uppercase tracking-tight">
                {cardDisplayName}
              </h2>
              <p className="text-[11px] sm:text-xs font-medium text-blue-100/85 truncate uppercase">
                {cardSubLabel}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-0.5">
              <div className="min-w-0">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/75">
                  {cardCodeLabel}
                </p>
                <p className="text-xs sm:text-[13px] font-bold text-[#FCD34D] tabular-nums truncate">
                  {cardCodeValue}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/75">
                  KELAS
                </p>
                <p className="text-xs sm:text-[13px] font-bold text-white tabular-nums truncate">
                  {cardClassValue}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/75">
                  SEMESTER
                </p>
                {(() => {
                  const currSem = String(activeSemester ?? school.semester ?? '2').trim();
                  const currTahun = String(activeTahunPelajaran ?? school.tahunPelajaran ?? '').trim();
                  const currPeriodKey = makeAcademicPeriodKey(currSem, currTahun);
                  const displayText = currTahun ? `${currSem} · ${currTahun}` : currSem;

                  if (onChangeAcademicPeriod && availableAcademicPeriods.length > 1) {
                    return (
                      <div className="relative -mx-1.5 -my-0.5 inline-flex items-center max-w-full rounded-lg hover:bg-white/15 transition">
                        <span className="px-1.5 py-0.5 pr-5 text-xs sm:text-[13px] font-bold text-white tabular-nums truncate">
                          {displayText}
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 text-amber-300 pointer-events-none absolute right-1 top-1/2 -translate-y-1/2" />
                        <select
                          aria-label="Pilih Tahun Ajaran dan Semester"
                          value={currPeriodKey}
                          onChange={(e) => {
                            const parsed = parseAcademicPeriodValue(e.target.value);
                            if (parsed) {
                              onChangeAcademicPeriod(parsed.semester, parsed.tahunPelajaran);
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
                    );
                  }

                  if (onChangeSemester && availableSemesters.length > 1) {
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          const idx = Math.max(0, availableSemesters.indexOf(currSem));
                          const nextSem = availableSemesters[(idx + 1) % availableSemesters.length];
                          onChangeSemester(nextSem);
                        }}
                        title="Klik untuk ganti semester aktif"
                        className="group -mx-1.5 -my-0.5 px-1.5 py-0.5 rounded-lg inline-flex items-center gap-1 max-w-full hover:bg-white/15 active:scale-[0.98] transition cursor-pointer"
                      >
                        <span className="text-xs sm:text-[13px] font-bold text-white tabular-nums truncate">
                          {displayText}
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 text-amber-300 shrink-0 transition-transform group-hover:translate-y-0.5" />
                      </button>
                    );
                  }

                  return (
                    <p className="text-xs sm:text-[13px] font-bold text-white tabular-nums truncate">
                      {displayText}
                    </p>
                  );
                })()}
              </div>
              <div className="min-w-0">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-blue-200/75">
                  TERCATAT
                </p>
                <p className="text-xs sm:text-[13px] font-bold text-[#FCD34D] tabular-nums truncate">
                  {students.length} Siswa
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Card Footer */}
        <div className="bg-black/20 border-t border-white/10 px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-blue-200/80 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate uppercase">
                {school.namaSekolah}
              </p>
              <p className="text-[10px] text-blue-100/75 truncate uppercase">
                {school.alamatSekolah || `Tahun Pelajaran ${activeTahunPelajaran ?? school.tahunPelajaran}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('kelas')}
            title="Buka Menu Kelas"
            aria-label="Buka Menu Kelas"
            className="w-9 h-9 rounded-full bg-white/10 border border-white/20 hover:bg-white/20 flex items-center justify-center text-white shrink-0 transition-colors cursor-pointer"
          >
            <GraduationCap className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Soft Ice-Blue Action Banner Card */}
      <div className="order-3 lg:order-2 lg:col-span-6 rounded-[24px] bg-gradient-to-br from-[#E7F1FF] via-[#F2F7FF] to-[#E2EEFF] text-slate-900 border border-blue-100 shadow-[0_10px_28px_rgba(37,99,235,0.08)] p-5 flex flex-col justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <FileSpreadsheet className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{syncStatusLabel}</span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 leading-tight text-balance">
            Siap Kelola &amp; Cetak Rapor
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
            <span className="font-semibold text-slate-800 tabular-nums">
              {classFilteredStudents.length} siswa
            </span>{' '}
            dan{' '}
            <span className="font-semibold text-slate-800 tabular-nums">
              {subjects.length} mata pelajaran
            </span>{' '}
            tercatat aktif. Kelola nilai sumatif, rapor akhir semester, atau cetak langsung sesuai
            ukuran kertas A4 / F4.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={syncingAllDb}
            onClick={onSyncNow}
            className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 text-xs sm:text-[13px] font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-slate-700 ${syncingAllDb ? 'animate-spin' : ''}`} />
            {syncingAllDb ? 'Menyinkronkan...' : 'Sinkronkan Database'}
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('cetak')}
            className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] text-white text-xs sm:text-[13px] font-semibold inline-flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 transition whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Pratinjau &amp; Cetak
          </button>
        </div>
      </div>

      {/* Semua Menu — Colorful App-Tile Icon Grid */}
      <section className="order-2 lg:order-3 lg:col-span-12 space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900">
            Semua Menu
          </h2>
          <button
            type="button"
            onClick={() => setShowMoreMenus((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 transition cursor-pointer whitespace-nowrap"
          >
            <span>{showMoreMenus ? 'Sembunyikan' : 'Menu Lainnya'}</span>
            {showMoreMenus ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-6 gap-1.5 sm:gap-4">
          {primaryTiles.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className="group flex flex-col items-center gap-1.5 py-1 min-w-0 cursor-pointer active:scale-95 transition-transform"
              >
                <span
                  className={`w-11 h-11 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center text-white shadow-md transition-transform group-hover:-translate-y-0.5 ${item.tileBg}`}
                >
                  <Icon className={`w-5 h-5 sm:w-6 sm:h-6 ${item.spin ? 'animate-spin' : ''}`} />
                </span>
                <span className="text-[11px] sm:text-xs font-medium text-slate-700 leading-tight text-center truncate w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {showMoreMenus && (
          <div className="pt-2 border-t border-slate-200/70 grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-10 gap-2 sm:gap-3">
            {extraTiles.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="group flex flex-col items-center gap-1.5 py-1 min-w-0 cursor-pointer active:scale-95 transition-transform"
                >
                  <span
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center text-white shadow-sm transition-transform group-hover:-translate-y-0.5 ${item.tileBg}`}
                  >
                    <Icon className={`w-5 h-5 ${item.spin ? 'animate-spin' : ''}`} />
                  </span>
                  <span className="text-[11px] font-medium text-slate-700 leading-tight text-center truncate w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Daftar Siswa — Clean Crisp White Individual Cards */}
      <section
        ref={studentListSectionRef}
        className="order-4 lg:order-4 lg:col-span-12 space-y-3 pt-1"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900 tabular-nums truncate">
            Daftar Siswa{' '}
            <span className="font-semibold text-slate-600">
              ({classFilteredStudents.length} Siswa)
            </span>
          </h3>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((prev) => !prev);
                if (!searchOpen) {
                  window.setTimeout(() => searchInputRef.current?.focus(), 60);
                } else {
                  setSearchQuery('');
                }
              }}
              aria-label="Cari siswa"
              title="Cari Siswa"
              className="hidden sm:inline-flex min-w-[36px] min-h-[36px] rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 items-center justify-center transition cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('rekap')}
              className="min-h-[36px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs transition cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-slate-600" />
              Semua Rekap
            </button>
            <button
              type="button"
              onClick={onAddNewStudent}
              className="min-h-[36px] px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shadow-sm transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Siswa Baru
            </button>
          </div>
        </div>

        {searchOpen && (
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa, NIS, NISN, atau kelas..."
              className="w-full min-h-[42px] pl-10 pr-10 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 shadow-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="p-1.5 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {displayedStudents.length === 0 ? (
          <div className="bg-white border border-slate-200/80 rounded-2xl p-8 text-center space-y-3 shadow-xs">
            <p className="text-sm font-medium text-slate-600">
              {searchQuery
                ? `Tidak ditemukan siswa untuk "${searchQuery}".`
                : 'Belum ada siswa pada filter kelas ini.'}
            </p>
            {!searchQuery && (
              <button
                type="button"
                onClick={onAddNewStudent}
                className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Tambah Data Siswa
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {displayedStudents.slice(0, 10).map((st) => {
              const isFocused = featuredStudent?.id === st.id;
              const filledCount = countFilledSubjects(st);
              return (
                <div
                  key={st.id}
                  className={`rounded-2xl px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 transition shadow-[0_2px_8px_rgba(15,23,42,0.04)] ${
                    isFocused
                      ? 'bg-white border border-blue-200 ring-1 ring-blue-100'
                      : 'bg-white border border-slate-200/80 hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectStudent(st.id)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 ${
                        isFocused
                          ? 'bg-[#DBEAFE] text-[#1D4ED8]'
                          : 'bg-[#EEF3FF] text-[#1E3A8A]'
                      }`}
                    >
                      {getInitials(st.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-slate-900 truncate uppercase">
                        {st.name}
                      </span>
                      <span className="block text-[11px] sm:text-xs text-slate-500 tabular-nums truncate">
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
                      className="min-h-[36px] px-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 transition whitespace-nowrap cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-slate-600" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onPrintStudent(st.id)}
                      className="min-h-[36px] px-2.5 rounded-xl bg-white border border-slate-200 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 text-slate-700 text-xs font-medium inline-flex items-center gap-1 transition whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-slate-600" />
                      <span>Rapor</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {displayedStudents.length > 10 && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => onNavigateTab('rekap')}
                  className="min-h-[40px] px-4 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-blue-700 shadow-xs transition cursor-pointer"
                >
                  Lihat Semua Daftar &amp; Rekap ({displayedStudents.length} siswa)
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
