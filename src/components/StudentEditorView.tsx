import { Fragment, useEffect, useState } from 'react';
import { Check, CheckCircle2, Plus, Printer, Save, ShieldCheck, Sparkles, X } from 'lucide-react';
import { SchoolConfig, Student, Subject } from '../types/sas';
import {
  calculateStudentOverallWithKkm,
  calculateSubjectAverage,
  formatScore,
  getFinalSubjectScore,
  groupSubjects,
  isAutoCompetencyNote,
  suggestCompetencyNote,
  suggestWaliKelasNote,
} from '../utils/calculations';

interface StudentEditorViewProps {
  students: Student[];
  selectedStudent: Student | undefined;
  subjects: Subject[];
  school: SchoolConfig;
  selectedClass: string;
  availableClasses: string[];
  onSelectClass: (className: string) => void;
  onSelectStudent: (studentId: string) => void;
  onUpdateStudent: (updated: Student) => void;
  onSaveStudentNow?: (updated: Student) => Promise<void>;
  onPrintStudent: (studentId: string) => void;
  onOpenWaliKelasTab?: () => void;
}

export function StudentEditorView({
  students,
  selectedStudent,
  subjects,
  school,
  selectedClass,
  availableClasses,
  onSelectClass,
  onSelectStudent,
  onUpdateStudent,
  onSaveStudentNow,
  onPrintStudent,
  onOpenWaliKelasTab,
}: StudentEditorViewProps) {
  const classStudents =
    selectedClass === 'ALL'
      ? students
      : students.filter((s) => (s.kelas || school.kelas || '').trim() === selectedClass);

  const activeStudent =
    classStudents.find((s) => s.id === selectedStudent?.id) ?? classStudents[0] ?? selectedStudent;

  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const studentId = activeStudent?.id ?? '';
  useEffect(() => {
    setNoteSaved(false);
    setNoteError(null);
  }, [studentId]);

  if (!activeStudent) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
        <p className="text-sm font-medium text-slate-700">
          Belum ada siswa dipilih atau daftar siswa masih kosong.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Silakan tambahkan siswa melalui menu Daftar &amp; Rekap Siswa.
        </p>
      </div>
    );
  }

  const student = activeStudent;
  const overall = calculateStudentOverallWithKkm(student, subjects, school.kkmDefault);
  const totalAbsence =
    student.attendance.sakit + student.attendance.izin + student.attendance.tanpaKeterangan;
  const grouped = groupSubjects(subjects);
  let rowIndex = 0;

  async function handleSaveCatatanClick() {
    setSavingNote(true);
    setNoteError(null);
    setNoteSaved(false);
    try {
      if (onSaveStudentNow) {
        await onSaveStudentNow(student);
      } else {
        onUpdateStudent(student);
      }
      setNoteSaved(true);
      window.setTimeout(() => {
        setNoteSaved(false);
      }, 2500);
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Gagal menyimpan Catatan Wali Kelas.');
    } finally {
      setSavingNote(false);
    }
  }

  function syncStudentWithScores(subjectId: string, nextScoreArray: number[]) {
    const nextStudent: Student = {
      ...student,
      scores: {
        ...student.scores,
        [subjectId]: nextScoreArray,
      },
    };
    const subj = subjects.find((s) => s.id === subjectId);
    if (subj) {
      const existingNote = student.competencyNotes?.[subjectId];
      if (isAutoCompetencyNote(subj.name, existingNote, school.kkmDefault)) {
        const nextFinal = getFinalSubjectScore(nextStudent, subjectId);
        const nextNotes = { ...(student.competencyNotes ?? {}) };
        if (nextFinal !== null) {
          nextNotes[subjectId] = suggestCompetencyNote(
            subj.name,
            nextFinal,
            school.kkmDefault,
            false
          );
        } else {
          delete nextNotes[subjectId];
        }
        nextStudent.competencyNotes = nextNotes;
      }
    }
    onUpdateStudent(nextStudent);
  }

  function updateScore(subjectId: string, scoreIdx: number, raw: string) {
    const normalized = raw.replace(',', '.');
    const current = [...(student.scores[subjectId] ?? [])];
    if (normalized === '') {
      current[scoreIdx] = Number.NaN;
    } else {
      const parsed = Number(normalized);
      if (!Number.isNaN(parsed)) {
        current[scoreIdx] = Math.max(0, Math.min(100, parsed));
      }
    }
    syncStudentWithScores(subjectId, current);
  }

  function addScoreSlot(subjectId: string) {
    const current = [...(student.scores[subjectId] ?? [])];
    current.push(80);
    syncStudentWithScores(subjectId, current);
  }

  function removeScoreSlot(subjectId: string, scoreIdx: number) {
    const current = [...(student.scores[subjectId] ?? [])];
    current.splice(scoreIdx, 1);
    syncStudentWithScores(subjectId, current);
  }

  return (
    <div className="space-y-6">
      {/* Top Student Switcher & Live Average Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
          <select
            value={selectedClass}
            onChange={(e) => {
              const cls = e.target.value;
              onSelectClass(cls);
              const firstInClass =
                cls === 'ALL'
                  ? students[0]
                  : students.find((s) => (s.kelas || school.kelas || '').trim() === cls);
              if (firstInClass) onSelectStudent(firstInClass.id);
            }}
            aria-label="Filter Kelas Siswa"
            className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
          >
            <option value="ALL">Semua Kelas</option>
            {availableClasses.map((cls) => (
              <option key={cls} value={cls}>
                Kelas {cls}
              </option>
            ))}
          </select>

          <select
            id="student-switcher"
            value={student.id}
            onChange={(e) => onSelectStudent(e.target.value)}
            className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[240px]"
          >
            {(classStudents.length > 0 ? classStudents : students).map((s) => (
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
          <div>
            <p className="text-xs text-slate-500">Perlu Penguatan (&lt;{school.kkmDefault})</p>
            <p className="text-sm font-semibold text-slate-800 font-mono-num">
              {overall.belowKkmCount} mapel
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

      {/* Student Identity & Attendance */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Identitas Siswa</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-600 mb-1">NIS</label>
              <input
                type="text"
                value={student.nis}
                onChange={(e) => onUpdateStudent({ ...student, nis: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-600 mb-1">NISN</label>
              <input
                type="text"
                value={student.nisn}
                onChange={(e) => onUpdateStudent({ ...student, nisn: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-600 mb-1">Kelas</label>
              <input
                type="text"
                value={student.kelas}
                onChange={(e) => onUpdateStudent({ ...student, kelas: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Nama Lengkap Siswa
              </label>
              <input
                type="text"
                value={student.name}
                onChange={(e) => onUpdateStudent({ ...student, name: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm font-medium uppercase border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Ketidakhadiran (Hari)</h3>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Sakit</label>
              <input
                type="number"
                min={0}
                value={student.attendance.sakit}
                onChange={(e) =>
                  onUpdateStudent({
                    ...student,
                    attendance: {
                      ...student.attendance,
                      sakit: Math.max(0, Number(e.target.value) || 0),
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Izin</label>
              <input
                type="number"
                min={0}
                value={student.attendance.izin}
                onChange={(e) =>
                  onUpdateStudent({
                    ...student,
                    attendance: {
                      ...student.attendance,
                      izin: Math.max(0, Number(e.target.value) || 0),
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Alfa</label>
              <input
                type="number"
                min={0}
                value={student.attendance.tanpaKeterangan}
                onChange={(e) =>
                  onUpdateStudent({
                    ...student,
                    attendance: {
                      ...student.attendance,
                      tanpaKeterangan: Math.max(0, Number(e.target.value) || 0),
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Subject Scores Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Rincian Nilai Sumatif per Mata Pelajaran
            </h3>
            <p className="text-xs text-slate-500">
              Masukkan nilai sumatif (Nilai 1, Nilai 2, dst.). Rerata Nilai mapel dan Rata-rata
              Akhir siswa dihitung otomatis.
            </p>
          </div>
          <span className="text-xs text-slate-500 font-mono-num">
            KKTP / KKM: {school.kkmDefault}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4 w-12 text-center">No</th>
                <th className="py-2.5 px-4 min-w-[230px]">Mata Pelajaran</th>
                <th className="py-2.5 px-4 w-32 text-right">Rerata Nilai</th>
                <th className="py-2.5 px-4">Rincian Nilai Sumatif (Nilai 1, 2, 3, ...)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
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
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex flex-col items-end">
                            <span
                              className={`font-mono-num font-semibold ${
                                avg === null
                                  ? 'text-slate-400'
                                  : belowKkm
                                    ? 'text-red-700'
                                    : 'text-slate-900'
                              }`}
                            >
                              {formatScore(avg)}
                            </span>
                            {avg !== null && (
                              <span
                                className={`text-[11px] ${
                                  belowKkm ? 'text-red-600' : 'text-emerald-700'
                                }`}
                              >
                                {belowKkm ? 'Di bawah KKM' : 'Tuntas'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex flex-wrap items-center gap-2">
                            {scores.map((val, idx) => (
                              <div
                                key={`${subj.id}-${idx}`}
                                className="inline-flex items-center border border-slate-200 rounded-md bg-white focus-within:border-blue-700"
                              >
                                <span className="px-2 py-1 text-[11px] text-slate-500 bg-slate-50 border-r border-slate-200 rounded-l-md">
                                  N{idx + 1}
                                </span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  max={100}
                                  value={Number.isNaN(val) ? '' : val}
                                  onChange={(e) => updateScore(subj.id, idx, e.target.value)}
                                  className="w-[68px] px-2 py-1 text-xs font-mono-num text-right text-slate-900 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => removeScoreSlot(subj.id, idx)}
                                  title={`Hapus Nilai ${idx + 1}`}
                                  className="px-1.5 py-1 text-slate-400 hover:text-red-600 transition-colors"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => addScoreSlot(subj.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3 h-3" />
                              Nilai {scores.length + 1}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                <td colSpan={2} className="py-3 px-4 text-sm text-slate-900">
                  Rata-rata Akhir Siswa ({overall.completedCount} Mata Pelajaran)
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-base text-blue-900">
                  {formatScore(overall.average)}
                </td>
                <td className="py-3 px-4 text-xs font-normal text-slate-600">
                  Total poin rerata seluruh mapel: {overall.totalPoints.toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Catatan Wali Kelas (Editable directly here & synced with Akun/Portal Wali Kelas) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Catatan Wali Kelas</h3>
            <p className="text-xs text-slate-500">
              Isi langsung catatan motivasi atau evaluasi siswa di sini (otomatis tersimpan dan
              tampil di lembar rapor cetak serta Portal Wali Kelas).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                onUpdateStudent({
                  ...student,
                  catatan: suggestWaliKelasNote(overall.average, totalAbsence),
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-700" />
              Buat Saran Catatan
            </button>
            {onOpenWaliKelasTab && (
              <button
                type="button"
                onClick={onOpenWaliKelasTab}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Kelola per Kelas
              </button>
            )}
          </div>
        </div>
        <textarea
          rows={3}
          maxLength={500}
          value={student.catatan}
          onChange={(e) => {
            setNoteSaved(false);
            setNoteError(null);
            onUpdateStudent({ ...student, catatan: e.target.value });
          }}
          placeholder="Tulis catatan motivasi atau evaluasi dari Wali Kelas..."
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
        />
        {noteError && (
          <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
            {noteError}
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <span className="font-mono-num">{(student.catatan ?? '').length}/500 karakter</span>
            {noteSaved && (
              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Catatan Wali Kelas tersimpan
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleSaveCatatanClick()}
            disabled={savingNote}
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              noteSaved
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-blue-800 text-white hover:bg-blue-900'
            }`}
          >
            {noteSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            {savingNote
              ? 'Menyimpan...'
              : noteSaved
                ? 'Catatan Tersimpan'
                : 'Simpan Catatan Wali Kelas'}
          </button>
        </div>
      </div>
    </div>
  );
}
