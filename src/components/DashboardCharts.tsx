import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, ChevronDown, Printer, RefreshCw, UserPlus } from 'lucide-react';
import { ActiveTab, SchoolConfig, Student, Subject } from '../types/sas';
import {
  calculateStudentOverallWithKkm,
  getEffectiveSubjectScore,
} from '../utils/calculations';
import {
  AcademicPeriod,
  makeAcademicPeriodKey,
  parseAcademicPeriodValue,
} from '../utils/semesterFilter';

type MainChartMode = 'kelas' | 'mapel' | 'predikat';
type SideChartMode = 'kelengkapan' | 'kehadiran';

interface DashboardChartsProps {
  school: SchoolConfig;
  students: Student[];
  classFilteredStudents: Student[];
  subjects: Subject[];
  selectedClass: string;
  activeSemester?: string;
  activeTahunPelajaran?: string;
  availableSemesters?: string[];
  availableAcademicPeriods?: AcademicPeriod[];
  syncingAllDb: boolean;
  syncStatusLabel: string;
  onChangeSemester?: (nextSemester: string) => void;
  onChangeAcademicPeriod?: (nextSemester: string, nextTahunPelajaran: string) => void;
  onSelectClass?: (className: string) => void;
  onSyncNow: () => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onAddNewStudent: () => void;
}

interface BarDatum {
  name: string;
  fullName: string;
  value: number;
  count: number;
  scoredCount: number;
  isPass?: boolean;
  color?: string;
  rangeLabel?: string;
}

interface DonutDatum {
  name: string;
  value: number;
  color: string;
  pct: number;
}

function shortenLabel(label: string, maxLen = 11): string {
  const cleaned = label.trim();
  if (cleaned.length <= maxLen) return cleaned;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const abbr = words
      .slice(0, 3)
      .map((w) => (w.length <= 3 ? w : w.slice(0, 3)))
      .join(' ');
    if (abbr.length <= maxLen + 2) return abbr;
  }
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

function countScoredSubjectsForStudent(student: Student, subjects: Subject[]): number {
  let count = 0;
  for (const subj of subjects) {
    if (getEffectiveSubjectScore(student, subj.id) !== null) {
      count += 1;
    }
  }
  return count;
}

export function DashboardCharts({
  school,
  students,
  classFilteredStudents,
  subjects,
  selectedClass,
  activeSemester,
  activeTahunPelajaran,
  availableSemesters = ['1', '2'],
  availableAcademicPeriods = [],
  syncingAllDb,
  syncStatusLabel,
  onChangeSemester,
  onChangeAcademicPeriod,
  onSelectClass,
  onSyncNow,
  onNavigateTab,
  onAddNewStudent,
}: DashboardChartsProps) {
  const [mainMode, setMainMode] = useState<MainChartMode>('kelas');
  const [sideMode, setSideMode] = useState<SideChartMode>('kelengkapan');

  const kkm = useMemo(() => {
    const raw = Number(school.kkmDefault);
    return Number.isFinite(raw) && raw > 0 ? Math.min(100, raw) : 75;
  }, [school.kkmDefault]);

  const currSem = String(activeSemester ?? school.semester ?? '2').trim();
  const currTahun = String(activeTahunPelajaran ?? school.tahunPelajaran ?? '').trim();
  const currPeriodKey = makeAcademicPeriodKey(currSem, currTahun);
  const periodDisplayText = currTahun ? `Sem ${currSem} · ${currTahun}` : `Semester ${currSem}`;

  // Per-student overall stats within current filter
  const filteredOveralls = useMemo(() => {
    return classFilteredStudents.map((student) => ({
      student,
      overall: calculateStudentOverallWithKkm(student, subjects, kkm),
      scoredCount: countScoredSubjectsForStudent(student, subjects),
    }));
  }, [classFilteredStudents, subjects, kkm]);

  const overallSummary = useMemo(() => {
    const scored = filteredOveralls.filter((entry) => entry.overall.average !== null);
    const avg =
      scored.length > 0
        ? scored.reduce((sum, entry) => sum + (entry.overall.average ?? 0), 0) / scored.length
        : null;
    const passCount = scored.filter((entry) => (entry.overall.average ?? 0) >= kkm).length;
    const belowCount = scored.length - passCount;
    return {
      scoredCount: scored.length,
      average: avg,
      passCount,
      belowCount,
    };
  }, [filteredOveralls, kkm]);

  // 1. Data: Per Kelas (uses ALL students so class comparison is meaningful)
  const classChartInfo = useMemo(() => {
    const byClass = new Map<string, Student[]>();
    for (const st of students) {
      const label = (st.kelas || school.kelas || 'Tanpa Kelas').trim();
      const list = byClass.get(label) ?? [];
      list.push(st);
      byClass.set(label, list);
    }

    const entries = Array.from(byClass.entries()).sort(([a], [b]) =>
      a.localeCompare(b, 'id', { numeric: true })
    );

    const computed = entries.map(([className, list]) => {
      let sum = 0;
      let scoredCount = 0;
      for (const st of list) {
        const res = calculateStudentOverallWithKkm(st, subjects, kkm);
        if (res.average !== null) {
          sum += res.average;
          scoredCount += 1;
        }
      }
      const avg = scoredCount > 0 ? Number((sum / scoredCount).toFixed(2)) : null;
      return { className, totalStudents: list.length, scoredCount, avg };
    });

    const hasAnyScore = computed.some((c) => c.avg !== null);

    const data: BarDatum[] = computed.map((c) => ({
      name: shortenLabel(c.className, 12),
      fullName: c.className,
      value: hasAnyScore ? (c.avg ?? 0) : c.totalStudents,
      count: c.totalStudents,
      scoredCount: c.scoredCount,
      isPass: c.avg !== null ? c.avg >= kkm : undefined,
      color: !hasAnyScore
        ? '#1D4ED8'
        : c.avg === null
          ? '#CBD5E1'
          : c.avg >= kkm
            ? '#1D4ED8'
            : '#D97706',
    }));

    return { data, hasAnyScore };
  }, [students, school.kelas, subjects, kkm]);

  // 2. Data: Per Mapel (uses classFilteredStudents)
  const subjectChartInfo = useMemo(() => {
    const sortedSubjects = [...subjects].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const data: BarDatum[] = [];
    for (const subj of sortedSubjects) {
      let sum = 0;
      let scoredCount = 0;
      for (const st of classFilteredStudents) {
        const val = getEffectiveSubjectScore(st, subj.id);
        if (val !== null) {
          sum += val;
          scoredCount += 1;
        }
      }
      if (scoredCount > 0) {
        const avg = Number((sum / scoredCount).toFixed(2));
        data.push({
          name: shortenLabel(subj.name, 10),
          fullName: subj.name,
          value: avg,
          count: classFilteredStudents.length,
          scoredCount,
          isPass: avg >= kkm,
          color: avg >= kkm ? '#1D4ED8' : '#D97706',
        });
      }
    }
    return { data, hasAnyScore: data.length > 0 };
  }, [subjects, classFilteredStudents, kkm]);

  // 3. Data: Distribusi Predikat (aligned to KKM)
  const predikatChartInfo = useMemo(() => {
    const aMin = Math.min(95, kkm + 15);
    const bMin = Math.min(aMin - 1, kkm + 5);
    let countA = 0;
    let countB = 0;
    let countC = 0;
    let countD = 0;

    for (const entry of filteredOveralls) {
      const avg = entry.overall.average;
      if (avg === null) continue;
      if (avg >= aMin) countA += 1;
      else if (avg >= bMin) countB += 1;
      else if (avg >= kkm) countC += 1;
      else countD += 1;
    }

    const total = countA + countB + countC + countD;
    const data: BarDatum[] = [
      {
        name: 'Predikat A',
        fullName: 'A · Sangat Baik',
        value: countA,
        count: total,
        scoredCount: countA,
        color: '#059669',
        rangeLabel: `≥ ${aMin}`,
      },
      {
        name: 'Predikat B',
        fullName: 'B · Baik',
        value: countB,
        count: total,
        scoredCount: countB,
        color: '#1D4ED8',
        rangeLabel: `${bMin}–${aMin - 1}`,
      },
      {
        name: 'Predikat C',
        fullName: 'C · Tuntas',
        value: countC,
        count: total,
        scoredCount: countC,
        color: '#D97706',
        rangeLabel: `${kkm}–${bMin - 1}`,
      },
      {
        name: 'Predikat D',
        fullName: 'D · Perlu Bimbingan',
        value: countD,
        count: total,
        scoredCount: countD,
        color: '#DC2626',
        rangeLabel: `< ${kkm}`,
      },
    ];

    return { data, total, aMin, bMin };
  }, [filteredOveralls, kkm]);

  // Companion Donut 1: Kelengkapan Nilai
  const completionInfo = useMemo(() => {
    const total = filteredOveralls.length;
    const subjCount = subjects.length;
    let lengkap = 0;
    let sebagian = 0;
    let belum = 0;

    for (const entry of filteredOveralls) {
      if (subjCount > 0 && entry.scoredCount >= subjCount) lengkap += 1;
      else if (entry.scoredCount > 0) sebagian += 1;
      else belum += 1;
    }

    const pct = total > 0 ? Math.round((lengkap / total) * 100) : 0;
    const items: DonutDatum[] = [
      {
        name: 'Lengkap',
        value: lengkap,
        color: '#059669',
        pct: total > 0 ? Math.round((lengkap / total) * 100) : 0,
      },
      {
        name: 'Sebagian',
        value: sebagian,
        color: '#1D4ED8',
        pct: total > 0 ? Math.round((sebagian / total) * 100) : 0,
      },
      {
        name: 'Belum Diisi',
        value: belum,
        color: '#CBD5E1',
        pct: total > 0 ? Math.round((belum / total) * 100) : 0,
      },
    ];

    const chartData =
      total === 0 ? [{ name: 'Kosong', value: 1, color: '#E2E8F0', pct: 0 }] : items.filter((d) => d.value > 0);

    return { total, lengkap, sebagian, belum, pct, items, chartData };
  }, [filteredOveralls, subjects.length]);

  // Companion Donut 2: Kehadiran
  const attendanceInfo = useMemo(() => {
    let sakit = 0;
    let izin = 0;
    let alpa = 0;
    for (const st of classFilteredStudents) {
      sakit += Math.max(0, Number(st.attendance?.sakit ?? 0) || 0);
      izin += Math.max(0, Number(st.attendance?.izin ?? 0) || 0);
      alpa += Math.max(0, Number(st.attendance?.tanpaKeterangan ?? 0) || 0);
    }
    const total = sakit + izin + alpa;
    const items: DonutDatum[] = [
      {
        name: 'Sakit',
        value: sakit,
        color: '#D97706',
        pct: total > 0 ? Math.round((sakit / total) * 100) : 0,
      },
      {
        name: 'Izin',
        value: izin,
        color: '#1D4ED8',
        pct: total > 0 ? Math.round((izin / total) * 100) : 0,
      },
      {
        name: 'Tanpa Keterangan',
        value: alpa,
        color: '#DC2626',
        pct: total > 0 ? Math.round((alpa / total) * 100) : 0,
      },
    ];

    const chartData =
      total === 0
        ? [{ name: 'Tidak Ada Absen', value: 1, color: '#E2E8F0', pct: 0 }]
        : items.filter((d) => d.value > 0);

    return { total, sakit, izin, alpa, items, chartData };
  }, [classFilteredStudents]);

  const activeDonutItems = sideMode === 'kelengkapan' ? completionInfo.items : attendanceInfo.items;
  const activeDonutChartData =
    sideMode === 'kelengkapan' ? completionInfo.chartData : attendanceInfo.chartData;
  const activeDonutHasData =
    sideMode === 'kelengkapan' ? completionInfo.total > 0 : attendanceInfo.total > 0;

  return (
    <div className="order-1 lg:col-span-12 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Main Interactive Bar Chart Panel */}
      <section className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 min-w-0">
        {/* Header Row: Title, Clean Unboxed Metadata, Academic Period Selector */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 leading-snug text-balance">
              Grafik Capaian &amp; Sebaran Nilai
            </h2>
            <p className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {selectedClass !== 'ALL' && (
                <>
                  <span className="font-semibold text-slate-700">{selectedClass}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{classFilteredStudents.length} siswa</span>
              <span aria-hidden="true">·</span>
              <span>{subjects.length} mapel</span>
              <span aria-hidden="true">·</span>
              <span>
                Rata-rata{' '}
                <strong className="font-semibold text-slate-800">
                  {overallSummary.average !== null ? overallSummary.average.toFixed(1) : '-'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>KKM {kkm}</span>
            </p>
          </div>

          {/* Academic Period / Semester Selector */}
          <div className="shrink-0">
            {onChangeAcademicPeriod && availableAcademicPeriods.length > 1 ? (
              <div className="relative inline-flex items-center">
                <Calendar className="w-3.5 h-3.5 text-slate-500 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" />
                <select
                  aria-label="Pilih Tahun Ajaran dan Semester"
                  value={currPeriodKey}
                  onChange={(e) => {
                    const parsed = parseAcademicPeriodValue(e.target.value);
                    if (parsed) {
                      onChangeAcademicPeriod(parsed.semester, parsed.tahunPelajaran);
                    }
                  }}
                  className="appearance-none min-h-[38px] pl-8 pr-7 rounded-lg bg-slate-50 border border-slate-200 hover:border-slate-300 text-xs font-semibold text-slate-800 tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 transition-colors"
                >
                  {availableAcademicPeriods.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
              </div>
            ) : onChangeSemester && availableSemesters.length > 1 ? (
              <button
                type="button"
                onClick={() => {
                  const idx = Math.max(0, availableSemesters.indexOf(currSem));
                  const nextSem = availableSemesters[(idx + 1) % availableSemesters.length];
                  onChangeSemester(nextSem);
                }}
                title="Klik untuk ganti semester aktif"
                className="min-h-[38px] px-3 rounded-lg bg-slate-50 border border-slate-200 hover:border-slate-300 text-xs font-semibold text-slate-800 tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 transition-colors"
              >
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>{periodDisplayText}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              </button>
            ) : (
              <div className="min-h-[38px] px-3 rounded-lg bg-slate-50 text-xs font-medium text-slate-700 tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>{periodDisplayText}</span>
              </div>
            )}
          </div>
        </div>

        {/* Segmented Control Tabs + Quiet Chart Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Mode Grafik Capaian"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            {(
              [
                { id: 'kelas', label: 'Per Kelas' },
                { id: 'mapel', label: 'Per Mapel' },
                { id: 'predikat', label: 'Predikat' },
              ] as const
            ).map((tab) => {
              const active = mainMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMainMode(tab.id)}
                  className={`min-h-[32px] px-3 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
            {mainMode === 'kelas' && !classChartInfo.hasAnyScore && (
              <span>Jumlah siswa per kelas (belum ada nilai)</span>
            )}
            {((mainMode === 'kelas' && classChartInfo.hasAnyScore) ||
              (mainMode === 'mapel' && subjectChartInfo.hasAnyScore)) && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[3px] bg-[#1D4ED8] shrink-0" />
                  Tuntas (≥{kkm})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[3px] bg-[#D97706] shrink-0" />
                  Di bawah KKM
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 border-t-2 border-dashed border-[#DC2626] shrink-0" />
                  KKM {kkm}
                </span>
              </>
            )}
            {mainMode === 'predikat' && predikatChartInfo.total > 0 && (
              <span>
                Tuntas:{' '}
                <strong className="font-semibold text-emerald-700">
                  {overallSummary.passCount} siswa
                </strong>{' '}
                · Perlu bimbingan:{' '}
                <strong className="font-semibold text-red-700">
                  {overallSummary.belowCount} siswa
                </strong>
              </span>
            )}
          </div>
        </div>

        {/* Chart Viewport */}
        <div className="w-full min-w-0 flex-1 flex flex-col justify-center">
          {students.length === 0 ? (
            <div className="h-[240px] sm:h-[260px] flex flex-col items-center justify-center text-center gap-3 px-4">
              <p className="text-sm font-medium text-slate-600 max-w-sm">
                Grafik capaian nilai dan sebaran kelas akan muncul otomatis setelah data siswa ditambahkan.
              </p>
              <button
                type="button"
                onClick={onAddNewStudent}
                className="min-h-[40px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Tambah Siswa Baru
              </button>
            </div>
          ) : mainMode === 'kelas' ? (
            <div className="h-[245px] sm:h-[265px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={classChartInfo.data}
                  margin={{ top: 12, right: 12, left: -12, bottom: 4 }}
                  barCategoryGap="24%"
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="name"
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                    tick={{ fill: '#475569', fontSize: 11, fontWeight: 500 }}
                  />
                  <YAxis
                    domain={classChartInfo.hasAnyScore ? [0, 100] : [0, 'auto']}
                    allowDecimals={!classChartInfo.hasAnyScore}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as BarDatum;
                      return (
                        <div className="bg-white border border-slate-200 rounded-xl shadow-md px-3 py-2 text-xs text-slate-700 space-y-1 tabular-nums">
                          <p className="font-bold text-slate-900">{d.fullName}</p>
                          {classChartInfo.hasAnyScore ? (
                            <>
                              <p>
                                Rata-rata:{' '}
                                <span className="font-semibold text-slate-900">
                                  {d.scoredCount > 0 ? d.value.toFixed(2) : 'Belum ada nilai'}
                                </span>
                              </p>
                              <p className="text-slate-500">
                                {d.scoredCount} dari {d.count} siswa ternilai
                              </p>
                              {d.scoredCount > 0 && (
                                <p
                                  className={
                                    d.isPass
                                      ? 'font-semibold text-emerald-700'
                                      : 'font-semibold text-amber-700'
                                  }
                                >
                                  {d.isPass ? `Di atas / sama dengan KKM ${kkm}` : `Di bawah KKM ${kkm}`}
                                </p>
                              )}
                            </>
                          ) : (
                            <p>
                              Jumlah Siswa:{' '}
                              <span className="font-semibold text-slate-900">{d.count} siswa</span>
                            </p>
                          )}
                        </div>
                      );
                    }}
                  />
                  {classChartInfo.hasAnyScore && (
                    <ReferenceLine
                      y={kkm}
                      stroke="#DC2626"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                  )}
                  <Bar
                    dataKey="value"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={52}
                    onClick={(entry) => {
                      const raw = (entry as unknown as BarDatum)?.fullName;
                      if (raw && onSelectClass) {
                        onSelectClass(selectedClass === raw ? 'ALL' : raw);
                      }
                    }}
                    className={onSelectClass ? 'cursor-pointer' : ''}
                  >
                    {classChartInfo.data.map((entry) => (
                      <Cell
                        key={entry.fullName}
                        fill={
                          selectedClass !== 'ALL' && selectedClass !== entry.fullName
                            ? '#CBD5E1'
                            : entry.color || '#1D4ED8'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : mainMode === 'mapel' ? (
            subjectChartInfo.hasAnyScore ? (
              <div className="h-[245px] sm:h-[265px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={subjectChartInfo.data}
                    margin={{ top: 12, right: 12, left: -12, bottom: 20 }}
                    barCategoryGap="22%"
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis
                      dataKey="name"
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                      interval={0}
                      angle={subjectChartInfo.data.length > 7 ? -28 : 0}
                      textAnchor={subjectChartInfo.data.length > 7 ? 'end' : 'middle'}
                      height={subjectChartInfo.data.length > 7 ? 48 : 28}
                      tick={{ fill: '#475569', fontSize: 10.5, fontWeight: 500 }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0].payload as BarDatum;
                        return (
                          <div className="bg-white border border-slate-200 rounded-xl shadow-md px-3 py-2 text-xs text-slate-700 space-y-1 max-w-[240px] tabular-nums">
                            <p className="font-bold text-slate-900">{d.fullName}</p>
                            <p>
                              Rata-rata:{' '}
                              <span className="font-semibold text-slate-900">
                                {d.value.toFixed(2)}
                              </span>
                            </p>
                            <p className="text-slate-500">
                              {d.scoredCount} dari {d.count} siswa memiliki nilai
                            </p>
                            <p
                              className={
                                d.isPass
                                  ? 'font-semibold text-emerald-700'
                                  : 'font-semibold text-amber-700'
                              }
                            >
                              {d.isPass ? `Tuntas (KKM ${kkm})` : `Perlu penguatan (< KKM ${kkm})`}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <ReferenceLine
                      y={kkm}
                      stroke="#DC2626"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={44}>
                      {subjectChartInfo.data.map((entry) => (
                        <Cell key={entry.fullName} fill={entry.color || '#1D4ED8'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-[245px] sm:h-[265px] flex flex-col items-center justify-center text-center gap-3 px-4">
                <p className="text-sm font-medium text-slate-600 max-w-sm">
                  Belum ada nilai mata pelajaran yang tercatat pada periode ini.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('input_rapor')}
                  className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Buka Input Rapor
                </button>
              </div>
            )
          ) : predikatChartInfo.total > 0 ? (
            <div className="h-[245px] sm:h-[265px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={predikatChartInfo.data}
                  margin={{ top: 12, right: 16, left: -12, bottom: 4 }}
                  barCategoryGap="28%"
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="name"
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                    tick={{ fill: '#475569', fontSize: 11.5, fontWeight: 500 }}
                  />
                  <YAxis
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as BarDatum;
                      const pct = d.count > 0 ? Math.round((d.value / d.count) * 100) : 0;
                      return (
                        <div className="bg-white border border-slate-200 rounded-xl shadow-md px-3 py-2 text-xs text-slate-700 space-y-1 tabular-nums">
                          <p className="font-bold text-slate-900">
                            {d.fullName} ({d.rangeLabel})
                          </p>
                          <p>
                            Jumlah:{' '}
                            <span className="font-semibold text-slate-900">
                              {d.value} siswa ({pct}%)
                            </span>
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={64}>
                    {predikatChartInfo.data.map((entry) => (
                      <Cell key={entry.name} fill={entry.color || '#1D4ED8'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[245px] sm:h-[265px] flex flex-col items-center justify-center text-center gap-3 px-4">
              <p className="text-sm font-medium text-slate-600 max-w-sm">
                Distribusi predikat A–D akan tampil setelah siswa memiliki nilai rata-rata.
              </p>
              <button
                type="button"
                onClick={() => onNavigateTab('input_rapor')}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                Buka Input Rapor
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Companion Donut Chart Panel + Primary Actions */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col gap-3 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 truncate">
            {sideMode === 'kelengkapan' ? 'Kelengkapan Nilai' : 'Kehadiran Siswa'}
          </h2>
          <div
            role="tablist"
            aria-label="Mode Grafik Ringkasan"
            className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sideMode === 'kelengkapan'}
              onClick={() => setSideMode('kelengkapan')}
              className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                sideMode === 'kelengkapan'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Nilai
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sideMode === 'kehadiran'}
              onClick={() => setSideMode('kehadiran')}
              className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                sideMode === 'kehadiran'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Absen
            </button>
          </div>
        </div>

        {/* Donut Visualization */}
        <div className="relative h-[168px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={activeDonutChartData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={52}
                outerRadius={74}
                paddingAngle={activeDonutHasData && activeDonutChartData.length > 1 ? 2 : 0}
                stroke="none"
                startAngle={90}
                endAngle={-270}
              >
                {activeDonutChartData.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              {activeDonutHasData && (
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload as DonutDatum;
                    return (
                      <div className="bg-white border border-slate-200 rounded-xl shadow-md px-3 py-1.5 text-xs text-slate-700 tabular-nums">
                        <span className="font-semibold text-slate-900">{d.name}:</span>{' '}
                        {d.value} {sideMode === 'kelengkapan' ? 'siswa' : 'hari'} ({d.pct}%)
                      </div>
                    );
                  }}
                />
              )}
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-display text-2xl font-extrabold text-slate-900 tabular-nums leading-none">
              {sideMode === 'kelengkapan' ? `${completionInfo.pct}%` : attendanceInfo.total}
            </span>
            <span className="mt-1 text-[11px] font-medium text-slate-500">
              {sideMode === 'kelengkapan'
                ? 'Lengkap'
                : attendanceInfo.total === 0
                  ? 'Nihil Absen'
                  : 'Total Hari'}
            </span>
          </div>
        </div>

        {/* Unboxed Tabular Legend */}
        <ul className="space-y-1.5 text-xs tabular-nums">
          {activeDonutItems.map((item) => (
            <li key={item.name} className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-slate-600 min-w-0 truncate">
                <span
                  className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate">{item.name}</span>
              </span>
              <span className="font-semibold text-slate-900 whitespace-nowrap shrink-0">
                {item.value}{' '}
                <span className="font-normal text-slate-500">
                  {sideMode === 'kelengkapan' ? `(${item.pct}%)` : 'hr'}
                </span>
              </span>
            </li>
          ))}
        </ul>

        {/* Footer Actions: Sync & Print */}
        <div className="mt-auto pt-3 border-t border-slate-100 space-y-2.5">
          <p className="text-[11px] text-slate-500 truncate" title={syncStatusLabel}>
            {syncStatusLabel}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={syncingAllDb}
              onClick={onSyncNow}
              className="min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-slate-600 shrink-0 ${syncingAllDb ? 'animate-spin' : ''}`}
              />
              <span className="truncate">{syncingAllDb ? 'Sinkron...' : 'Sinkronkan'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('cetak')}
              className="min-h-[40px] px-3 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Cetak Rapor</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
