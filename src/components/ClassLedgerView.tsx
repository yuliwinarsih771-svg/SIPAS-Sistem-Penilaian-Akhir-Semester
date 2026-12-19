import { useMemo, useState } from 'react';
import { Database, Download, Edit3, Plus, Printer, Search, Trash2 } from 'lucide-react';
import { InputRaporEntry, SchoolConfig, Student, Subject } from '../types/sas';
import {
  calculateStudentOverallWithKkm,
  computePerClassRankMap,
  computeRankedClassList,
  formatScore,
  getEffectiveSubjectScore,
} from '../utils/calculations';

interface ClassLedgerViewProps {
  students: Student[];
  subjects: Subject[];
  school: SchoolConfig;
  selectedStudentId: string;
  selectedClass: string;
  availableClasses: string[];
  inputRaporEntries?: InputRaporEntry[];
  onSelectClass: (className: string) => void;
  onSelectAndEdit: (studentId: string) => void;
  onSelectAndPrint: (studentId: string) => void;
  onOpenPersonalEntry?: (studentId: string, targetTab: 'rapor' | 'cetak', entryKelas?: string) => void;
  onOpenInputRaporTab?: () => void;
  onAddStudent: (student: Omit<Student, 'id'>) => void;
  onDeleteStudent: (studentId: string) => void;
  allowManageStudents?: boolean;
  hideAllClassesOption?: boolean;
  defaultSortByRank?: boolean;
  editButtonLabel?: string;
}

export function ClassLedgerView({
  students,
  subjects,
  school,
  selectedStudentId,
  selectedClass,
  availableClasses,
  inputRaporEntries = [],
  onSelectClass,
  onSelectAndEdit,
  onSelectAndPrint,
  onOpenPersonalEntry,
  onOpenInputRaporTab,
  onAddStudent,
  onDeleteStudent,
  allowManageStudents = true,
  hideAllClassesOption = false,
  defaultSortByRank = false,
  editButtonLabel = 'Nilai',
}: ClassLedgerViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'summary' | 'matrix'>('summary');
  const [sortBy, setSortBy] = useState<'default' | 'rank'>(defaultSortByRank ? 'rank' : 'default');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNis, setNewNis] = useState('');
  const [newNisn, setNewNisn] = useState('');
  const [newKelas, setNewKelas] = useState(
    selectedClass !== 'ALL' ? selectedClass : school.kelas || 'X-7'
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const personalEntryByStudentId = useMemo(() => {
    const map = new Map<string, InputRaporEntry>();
    for (const entry of inputRaporEntries) {
      const prev = map.get(entry.studentId);
      if (!prev || (entry.updatedAt ?? '') >= (prev.updatedAt ?? '')) {
        map.set(entry.studentId, entry);
      }
    }
    return map;
  }, [inputRaporEntries]);

  const uniquePersonalEntries = useMemo(
    () =>
      Array.from(personalEntryByStudentId.values()).sort((a, b) =>
        (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
      ),
    [personalEntryByStudentId]
  );

  const classFilteredStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    const targetCls = selectedClass.trim().toLowerCase();
    return students.filter((s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls);
  }, [students, selectedClass, school.kelas]);

  const perClassRankMap = useMemo(
    () => computePerClassRankMap(students, subjects, school.kelas, school.kkmDefault),
    [students, subjects, school.kelas, school.kkmDefault]
  );

  const rankedEntries = useMemo(() => {
    const entries = computeRankedClassList(classFilteredStudents, subjects, school.kkmDefault);
    if (selectedClass === 'ALL') {
      return entries.map((entry) => ({
        ...entry,
        rank: perClassRankMap[entry.student.id]?.rank ?? entry.rank,
      }));
    }
    return entries;
  }, [classFilteredStudents, subjects, school.kkmDefault, selectedClass, perClassRankMap]);

  const studentStats = useMemo(() => {
    if (sortBy === 'rank') {
      return rankedEntries;
    }
    return classFilteredStudents.map((s) => ({
      student: s,
      overall: calculateStudentOverallWithKkm(s, subjects, school.kkmDefault),
      rank: perClassRankMap[s.id]?.rank ?? 0,
    }));
  }, [sortBy, rankedEntries, classFilteredStudents, subjects, school.kkmDefault, perClassRankMap]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return studentStats;
    return studentStats.filter(
      ({ student }) =>
        student.name.toLowerCase().includes(q) ||
        student.nis.toLowerCase().includes(q) ||
        student.nisn.toLowerCase().includes(q)
    );
  }, [studentStats, searchQuery]);

  const classSummary = useMemo(() => {
    const scored = rankedEntries.filter((e) => e.overall.average !== null);
    if (scored.length === 0) {
      return { classAvg: null, topStudent: null };
    }

    const total = scored.reduce((acc, x) => acc + (x.overall.average ?? 0), 0);
    const top = scored[0];
    return {
      classAvg: total / scored.length,
      topStudent: {
        name: top.student.name,
        avg: top.overall.average ?? 0,
        totalPoints: top.overall.totalPoints,
      },
    };
  }, [rankedEntries]);

  function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const targetKelas =
      newKelas.trim() || (selectedClass !== 'ALL' ? selectedClass : school.kelas || 'X-7');
    onAddStudent({
      name: newName.trim().toUpperCase(),
      nis: newNis.trim() || '-',
      nisn: newNisn.trim() || '-',
      kelas: targetKelas,
      enrolledSubjectIds: subjects.map((s) => s.id),
      scores: {},
      attendance: { sakit: 0, izin: 0, tanpaKeterangan: 0 },
      catatan: 'Tetap semangat dalam belajar dan terus tingkatkan prestasimu!',
    });
    setNewName('');
    setNewNis('');
    setNewNisn('');
    setShowAddForm(false);
  }

  function handleDownloadCsv() {
    const headers = [
      'Peringkat',
      'Kelas',
      'NIS',
      'NISN',
      'Nama Siswa',
      ...subjects.map((s) => `"${s.name.replace(/"/g, '""')}"`),
      'Akumulasi Nilai',
      'Rata-rata Akhir',
      'Sakit',
      'Izin',
      'Tanpa Keterangan',
    ];

    const rows = studentStats.map(({ student, overall, rank }) => {
      const subjValues = subjects.map((subj) => {
        const avg = getEffectiveSubjectScore(student, subj.id);
        return avg !== null ? avg.toFixed(2) : '';
      });
      return [
        rank,
        `"${student.kelas}"`,
        `"${student.nis}"`,
        `"${student.nisn}"`,
        `"${student.name.replace(/"/g, '""')}"`,
        ...subjValues,
        overall.completedCount > 0 ? overall.totalPoints.toFixed(2) : '',
        overall.average !== null ? overall.average.toFixed(2) : '',
        student.attendance.sakit,
        student.attendance.izin,
        student.attendance.tanpaKeterangan,
      ].join(',');
    });

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const classLabel = selectedClass === 'ALL' ? 'Semua_Kelas' : selectedClass.replace(/\s+/g, '_');
    a.download = `Rekap_SAS_${classLabel}_${school.semester}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* KPI Overview Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Jumlah Siswa</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
            {classFilteredStudents.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {selectedClass === 'ALL' ? 'Semua Kelas' : `Kelas ${selectedClass}`} · Semester{' '}
            {school.semester}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Rata-rata Kelas</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
            {formatScore(classSummary.classAvg)}
          </p>
          <p className="mt-1 text-xs text-slate-500">KKTP / KKM Acuan: {school.kkmDefault}</p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Peringkat 1 (Akumulasi 1 Siswa)</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-700 font-mono-num">
            {classSummary.topStudent ? classSummary.topStudent.totalPoints.toFixed(2) : '-'}
          </p>
          <p className="mt-1 text-xs text-slate-600 truncate">
            {classSummary.topStudent
              ? `${classSummary.topStudent.name} (${formatScore(classSummary.topStudent.avg)})`
              : 'Belum ada nilai'}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Mata Pelajaran Aktif</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
            {subjects.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Fase {school.fase} · {school.tahunPelajaran}</p>
        </div>
      </div>

      {/* Pulled Personal Account Entries Panel */}
      {allowManageStudents && uniquePersonalEntries.length > 0 && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-blue-200/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Database className="w-4 h-4 text-blue-800 shrink-0" />
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-semibold text-blue-950">
                  Data Akun Personal yang Ditarik ({uniquePersonalEntries.length})
                </h3>
                <p className="text-[11px] text-blue-900/80">
                  Langsung tampil di daftar siswa, rekap nilai, rapor nilai jadi, serta menu Pratinjau &amp; Cetak.
                </p>
              </div>
            </div>
            {onOpenInputRaporTab && (
              <button
                type="button"
                onClick={onOpenInputRaporTab}
                className="px-2.5 py-1.5 text-xs font-medium text-blue-900 bg-white border border-blue-200 rounded-md hover:bg-blue-100/60 whitespace-nowrap shrink-0"
              >
                Kelola Akun Personal
              </button>
            )}
          </div>
          <div className="divide-y divide-blue-200/70 bg-white">
            {uniquePersonalEntries.slice(0, 6).map((entry) => {
              const formattedDate = entry.updatedAt
                ? new Date(entry.updatedAt).toLocaleString('id-ID', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })
                : '';
              return (
                <div
                  key={`${entry.accountId}_${entry.studentId}`}
                  className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-blue-50/30"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {entry.studentName}
                      </span>
                      <span className="px-1.5 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 rounded">
                        Kelas {entry.kelas || school.kelas}
                      </span>
                      <span className="px-1.5 py-0.5 text-[11px] font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded">
                        @{entry.accountUsername}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      NIS {entry.nis || '-'}
                      {entry.nisn ? ` / NISN ${entry.nisn}` : ''} ·{' '}
                      <span className="font-semibold text-blue-900">
                        {entry.filledSubjectsCount} mapel terisi
                      </span>
                      {entry.averageFinalScore !== undefined && (
                        <>
                          {' '}
                          · Rata-rata{' '}
                          <span className="font-mono-num font-semibold text-emerald-700">
                            {entry.averageFinalScore.toFixed(2)}
                          </span>
                        </>
                      )}
                      {formattedDate ? ` · ${formattedDate}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenPersonalEntry) {
                          onOpenPersonalEntry(entry.studentId, 'rapor', entry.kelas);
                        } else {
                          onSelectAndEdit(entry.studentId);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Lihat / Edit Rapor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenPersonalEntry) {
                          onOpenPersonalEntry(entry.studentId, 'cetak', entry.kelas);
                        } else {
                          onSelectAndPrint(entry.studentId);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Pratinjau &amp; Cetak
                    </button>
                  </div>
                </div>
              );
            })}
            {uniquePersonalEntries.length > 6 && onOpenInputRaporTab && (
              <div className="px-4 py-2 text-right bg-slate-50/70">
                <button
                  type="button"
                  onClick={onOpenInputRaporTab}
                  className="text-xs font-medium text-blue-800 hover:underline"
                >
                  Lihat semua {uniquePersonalEntries.length} entri akun personal →
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 flex-wrap">
          <select
            value={selectedClass}
            onChange={(e) => {
              const val = e.target.value;
              onSelectClass(val);
              if (val !== 'ALL') setNewKelas(val);
            }}
            aria-label="Filter Kelas"
            className="px-3 py-2 text-xs sm:text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 shrink-0"
          >
            {!hideAllClassesOption && <option value="ALL">Semua Kelas ({students.length})</option>}
            {availableClasses.map((cls) => (
              <option key={cls} value={cls}>
                Kelas {cls}
              </option>
            ))}
          </select>

          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa, NIS, atau NISN..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-md self-start">
            <button
              type="button"
              onClick={() => setViewMode('summary')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'summary'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ringkasan Siswa
            </button>
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'matrix'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Matriks Semua Mapel
            </button>
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-md self-start">
            <button
              type="button"
              onClick={() => setSortBy('rank')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                sortBy === 'rank'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Urut Peringkat
            </button>
            <button
              type="button"
              onClick={() => setSortBy('default')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                sortBy === 'default'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Urut Daftar
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh Rekap CSV
          </button>
          {allowManageStudents && (
            <button
              type="button"
              onClick={() => {
                if (!showAddForm && selectedClass !== 'ALL') {
                  setNewKelas(selectedClass);
                }
                setShowAddForm((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Siswa
            </button>
          )}
        </div>
      </div>

      {/* Inline Add Student Form */}
      {showAddForm && (
        <form
          onSubmit={handleCreateStudent}
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Tambah Siswa Baru</h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Tutup
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kelas *</label>
              <input
                type="text"
                required
                list="ledger-class-options"
                value={newKelas}
                onChange={(e) => setNewKelas(e.target.value)}
                placeholder="Misal: X-7"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
              <datalist id="ledger-class-options">
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Lengkap Siswa *
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Contoh: AHMAD FAUZAN"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NIS</label>
              <input
                type="text"
                value={newNis}
                onChange={(e) => setNewNis(e.target.value)}
                placeholder="Contoh: 13155"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">NISN</label>
              <input
                type="text"
                value={newNisn}
                onChange={(e) => setNewNisn(e.target.value)}
                placeholder="Contoh: 0091234567"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900"
            >
              Simpan Siswa
            </button>
          </div>
        </form>
      )}

      {/* Main Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              {students.length === 0
                ? 'Belum ada data siswa di kelas ini.'
                : 'Tidak ada siswa yang cocok dengan kata kunci pencarian.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan siswa baru atau ubah kata kunci pencarian Anda.
            </p>
          </div>
        ) : viewMode === 'summary' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 w-16 text-center">Peringkat</th>
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">NIS / NISN</th>
                  <th className="py-3 px-4 text-right">Mapel Dinilai</th>
                  <th className="py-3 px-4 text-right">Akumulasi (1 Siswa)</th>
                  <th className="py-3 px-4 text-right">Rata-rata Akhir</th>
                  <th className="py-3 px-4">Status Capaian</th>
                  <th className="py-3 px-4 text-right">Absensi (S/I/A)</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map(({ student, overall, rank }) => {
                  const isSelected = student.id === selectedStudentId;
                  const statusText =
                    overall.average === null
                      ? 'Belum Ada Nilai'
                      : overall.belowKkmCount === 0
                        ? 'Tuntas Semua'
                        : `${overall.belowKkmCount} Mapel < KKM`;

                  const statusClass =
                    overall.average === null
                      ? 'text-slate-500'
                      : overall.belowKkmCount === 0
                        ? 'text-emerald-700 font-medium'
                        : 'text-amber-700 font-medium';

                  return (
                    <tr
                      key={student.id}
                      className={`transition-colors hover:bg-slate-50/80 ${
                        isSelected ? 'bg-blue-50/40' : ''
                      }`}
                    >
                      <td className="py-3 px-4 text-center font-mono-num text-xs font-semibold text-slate-700">
                        {overall.completedCount > 0 ? `#${rank}` : '-'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const personalEntry = personalEntryByStudentId.get(student.id);
                              if (personalEntry && onOpenPersonalEntry) {
                                onOpenPersonalEntry(student.id, 'rapor', personalEntry.kelas);
                              } else {
                                onSelectAndEdit(student.id);
                              }
                            }}
                            className="font-medium text-slate-900 hover:text-blue-800 text-left"
                          >
                            {student.name}
                          </button>
                          {(personalEntryByStudentId.has(student.id) ||
                            student.lastInputByUsername) && (
                            <span
                              title={`Diinput melalui akun personal @${
                                personalEntryByStudentId.get(student.id)?.accountUsername ||
                                student.lastInputByUsername
                              }`}
                              className="px-1.5 py-0.5 text-[10px] font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded whitespace-nowrap"
                            >
                              Personal
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{student.kelas}</td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                        {student.nis} / {student.nisn}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600">
                        {overall.completedCount}/{overall.totalSubjects}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-blue-900">
                        {overall.completedCount > 0 ? overall.totalPoints.toFixed(2) : '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                        {formatScore(overall.average)}
                      </td>
                      <td className={`py-3 px-4 text-xs ${statusClass}`}>{statusText}</td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600">
                        {student.attendance.sakit}/{student.attendance.izin}/
                        {student.attendance.tanpaKeterangan}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const personalEntry = personalEntryByStudentId.get(student.id);
                              const hasSumatif = Object.values(student.scores ?? {}).some(
                                (arr) => Array.isArray(arr) && arr.length > 0
                              );
                              if ((personalEntry || student.lastInputByUsername) && !hasSumatif && onOpenPersonalEntry) {
                                onOpenPersonalEntry(
                                  student.id,
                                  'rapor',
                                  personalEntry?.kelas || student.kelas
                                );
                              } else {
                                onSelectAndEdit(student.id);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            {(personalEntryByStudentId.has(student.id) || student.lastInputByUsername) &&
                            !Object.values(student.scores ?? {}).some(
                              (arr) => Array.isArray(arr) && arr.length > 0
                            )
                              ? 'Rapor'
                              : editButtonLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectAndPrint(student.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 whitespace-nowrap shrink-0"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Cetak
                          </button>
                          {allowManageStudents &&
                            (confirmDeleteId === student.id ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteStudent(student.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2 py-1.5 text-xs font-medium text-white bg-red-600 rounded hover:bg-red-700 whitespace-nowrap shrink-0"
                              >
                                Konfirmasi Hapus
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(student.id)}
                                title="Hapus siswa"
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="py-2.5 px-3 sticky left-0 bg-slate-50 z-10 border-r border-slate-200 min-w-[200px]">
                    Nama Siswa
                  </th>
                  {subjects.map((subj, idx) => (
                    <th
                      key={subj.id}
                      title={subj.name}
                      className="py-2.5 px-2.5 text-right min-w-[76px] whitespace-nowrap"
                    >
                      {idx + 1}. {subj.name.length > 14 ? `${subj.name.slice(0, 12)}..` : subj.name}
                    </th>
                  ))}
                  <th className="py-2.5 px-3 text-right bg-slate-50 text-slate-700 border-l border-slate-200 min-w-[110px]">
                    Akumulasi (1 Siswa)
                  </th>
                  <th className="py-2.5 px-3 text-right bg-blue-50/70 text-blue-900 border-l border-slate-200 min-w-[96px]">
                    Rerata Akhir
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map(({ student, overall }) => (
                  <tr key={student.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 sticky left-0 bg-white z-10 border-r border-slate-200 font-medium text-slate-900">
                      <div className="flex items-center gap-1.5 max-w-[200px]">
                        <button
                          type="button"
                          onClick={() => {
                            const personalEntry = personalEntryByStudentId.get(student.id);
                            if (personalEntry && onOpenPersonalEntry) {
                              onOpenPersonalEntry(student.id, 'rapor', personalEntry.kelas);
                            } else {
                              onSelectAndEdit(student.id);
                            }
                          }}
                          className="hover:text-blue-800 text-left truncate block"
                        >
                          {student.name}
                        </button>
                        {(personalEntryByStudentId.has(student.id) ||
                          student.lastInputByUsername) && (
                          <span className="px-1 py-0.5 text-[9px] font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded shrink-0">
                            Personal
                          </span>
                        )}
                      </div>
                    </td>
                    {subjects.map((subj) => {
                      const avg = getEffectiveSubjectScore(student, subj.id);
                      const belowKkm = avg !== null && Number(avg.toFixed(2)) < school.kkmDefault;
                      return (
                        <td
                          key={subj.id}
                          className={`py-2.5 px-2.5 text-right font-mono-num ${
                            belowKkm ? 'text-red-700 font-medium bg-red-50/40' : 'text-slate-700'
                          }`}
                        >
                          {formatScore(avg)}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-800 border-l border-slate-200">
                      {overall.completedCount > 0 ? overall.totalPoints.toFixed(2) : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-blue-900 bg-blue-50/40 border-l border-slate-200">
                      {formatScore(overall.average)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
