import { useMemo, useState } from 'react';
import { Layers, Plus, Printer, Trash2, Users } from 'lucide-react';
import { ActiveTab, SchoolConfig, Student, Subject, WaliKelasAccount } from '../types/sas';
import {
  calculateStudentOverallWithKkm,
  computeRankedClassList,
  formatScore,
} from '../utils/calculations';
import { resolveWaliAccountForClass } from '../utils/semesterFilter';

interface ClassMenuViewProps {
  students: Student[];
  subjects: Subject[];
  school: SchoolConfig;
  selectedClass: string;
  waliKelasAccounts?: WaliKelasAccount[];
  onSelectClassAndNavigate: (className: string, targetTab: ActiveTab) => void;
  onUpdateSchool: (school: SchoolConfig) => void;
}

export function ClassMenuView({
  students,
  subjects,
  school,
  selectedClass,
  waliKelasAccounts = [],
  onSelectClassAndNavigate,
  onUpdateSchool,
}: ClassMenuViewProps) {
  const [newClassName, setNewClassName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const classList = useMemo(() => {
    const set = new Set<string>();
    if (school.kelas?.trim()) set.add(school.kelas.trim());
    for (const c of school.classes ?? []) {
      if (c.trim()) set.add(c.trim());
    }
    for (const st of students) {
      if (st.kelas?.trim()) set.add(st.kelas.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [school.kelas, school.classes, students]);

  const classRows = useMemo(() => {
    return classList.map((className) => {
      const targetCls = className.trim().toLowerCase();
      const list = students.filter(
        (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls
      );
      const ranked = computeRankedClassList(list, subjects, school.kkmDefault);
      const scored = ranked.filter((x) => x.overall.average !== null);

      const classAvg =
        scored.length > 0
          ? scored.reduce((acc, x) => acc + (x.overall.average ?? 0), 0) / scored.length
          : null;

      const topEntry = scored[0] ?? null;

      return {
        className,
        studentCount: list.length,
        scoredCount: scored.length,
        average: classAvg,
        topStudent: topEntry
          ? { name: topEntry.student.name, overall: topEntry.overall }
          : null,
      };
    });
  }, [classList, students, subjects, school.kelas, school.kkmDefault]);

  const overallSchoolAvg = useMemo(() => {
    const valid = students
      .map((st) => calculateStudentOverallWithKkm(st, subjects, school.kkmDefault).average)
      .filter((v): v is number => v !== null);
    if (valid.length === 0) return null;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
  }, [students, subjects, school.kkmDefault]);

  function handleAddClass(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newClassName.trim().toUpperCase();
    if (!cleaned) {
      setFormError('Masukkan nama kelas terlebih dahulu.');
      return;
    }
    if (classList.some((c) => c.toUpperCase() === cleaned)) {
      setFormError(`Kelas ${cleaned} sudah ada dalam daftar.`);
      return;
    }

    const updatedClasses = Array.from(new Set([...classList, cleaned])).sort((a, b) =>
      a.localeCompare(b)
    );
    onUpdateSchool({
      ...school,
      classes: updatedClasses,
    });
    setNewClassName('');
    setFormError(null);
  }

  function handleDeleteEmptyClass(className: string) {
    const nextClasses = classList.filter((c) => c !== className);
    const nextDefaultKelas =
      school.kelas === className ? (nextClasses[0] ?? 'X-7') : school.kelas;
    onUpdateSchool({
      ...school,
      kelas: nextDefaultKelas,
      classes: nextClasses,
    });
  }

  return (
    <div className="space-y-6">
      {/* KPI Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Jumlah Kelas</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
            {classRows.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Semester {school.semester} · {school.tahunPelajaran}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Total Siswa Terdaftar</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
            {students.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Tersebar di semua kelas</p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Rata-rata Keseluruhan</p>
          <p className="mt-1 text-2xl font-semibold text-blue-900 font-mono-num">
            {formatScore(overallSchoolAvg)}
          </p>
          <p className="mt-1 text-xs text-slate-500">KKTP / KKM Acuan: {school.kkmDefault}</p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Mata Pelajaran Aktif</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
            {subjects.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Fase {school.fase}</p>
        </div>
      </div>

      {/* Add Class Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Kelola Daftar Kelas</h2>
            <p className="text-xs text-slate-500">
              Tambahkan kelas baru atau pilih kelas untuk melihat rekap nilai, gabung nilai mapel,
              dan cetak rapor per kelas.
            </p>
          </div>

          <form onSubmit={handleAddClass} className="flex items-center gap-2 shrink-0">
            <input
              type="text"
              value={newClassName}
              onChange={(e) => {
                setNewClassName(e.target.value);
                setFormError(null);
              }}
              placeholder="Nama kelas baru (misal: X-9)"
              className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 w-52"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Kelas
            </button>
          </form>
        </div>

        {formError && <p className="text-xs text-red-700">{formError}</p>}
      </div>

      {/* Class Directory Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Daftar Kelas ({classRows.length})
            </h3>
            <p className="text-xs text-slate-500">
              Klik salah satu tombol aksi pada baris kelas untuk langsung membuka data kelas
              tersebut.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectClassAndNavigate('ALL', 'rekap')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Users className="w-3.5 h-3.5" />
            Lihat Semua Kelas ({students.length} Siswa)
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-12 text-center">No</th>
                <th className="py-3 px-4">Kelas</th>
                <th className="py-3 px-4">Wali Kelas</th>
                <th className="py-3 px-4 text-right">Jumlah Siswa</th>
                <th className="py-3 px-4 text-right">Siswa Dinilai</th>
                <th className="py-3 px-4 text-right">Rata-rata Kelas</th>
                <th className="py-3 px-4">Peringkat 1 Kelas</th>
                <th className="py-3 px-4 text-right">Aksi Kelas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classRows.map((row, idx) => {
                const isSelected = selectedClass === row.className;
                const matchedWali = resolveWaliAccountForClass(
                  waliKelasAccounts,
                  row.className,
                  school.tahunPelajaran
                );
                return (
                  <tr
                    key={row.className}
                    className={`transition-colors hover:bg-slate-50/70 ${
                      isSelected ? 'bg-blue-50/40' : ''
                    }`}
                  >
                    <td className="py-3 px-4 text-center font-mono-num text-xs text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      Kelas {row.className}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {matchedWali ? (
                        <div>
                          <span className="font-medium text-slate-900 block">
                            {matchedWali.fullName}
                          </span>
                          <span className="font-mono-num text-slate-500">
                            @{matchedWali.username}{' '}
                            {matchedWali.waliEmail || matchedWali.hasPassword
                              ? '· Aktif'
                              : '· Belum aktif'}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-400">Belum diatur</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                      {row.studentCount} siswa
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-600">
                      {row.scoredCount} / {row.studentCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-blue-900">
                      {formatScore(row.average)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {row.topStudent
                        ? `${row.topStudent.name} (${row.topStudent.overall.totalPoints.toFixed(2)} · ${formatScore(row.topStudent.overall.average)})`
                        : '-'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectClassAndNavigate(row.className, 'rekap')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <Users className="w-3.5 h-3.5" />
                          Rekap
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectClassAndNavigate(row.className, 'gabung')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          Gabung Nilai
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectClassAndNavigate(row.className, 'cetak')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 whitespace-nowrap shrink-0"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Cetak
                        </button>
                        {row.studentCount === 0 && classRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteEmptyClass(row.className)}
                            title="Hapus kelas kosong"
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
