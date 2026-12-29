import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ListChecks,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  EkstrakurikulerItem,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';
import { resolveWaliAccountForClass } from '../utils/semesterFilter';
import {
  calculateSubjectAverage,
  formatFinalScore,
  formatScore,
  getCompetencyLevelLabel,
  getFinalSubjectScore,
  groupSubjects,
  isAutoCompetencyNote,
  resolveCompetencyNote,
  suggestCompetencyNote,
  suggestWaliKelasNote,
} from '../utils/calculations';
import { loadKotaTanggalOverride, saveKotaTanggalOverride } from '../utils/kotaTanggal';
import { KotaTanggalEditor } from './KotaTanggalEditor';
import { KepalaSekolahEditor } from './KepalaSekolahEditor';

interface FinalReportEditorViewProps {
  students: Student[];
  selectedStudent: Student | undefined;
  subjects: Subject[];
  school: SchoolConfig;
  selectedClass: string;
  availableClasses: string[];
  waliKelasAccounts?: WaliKelasAccount[];
  onSelectClass: (className: string) => void;
  onSelectStudent: (studentId: string) => void;
  onUpdateStudent: (updated: Student) => void;
  onSaveStudentNow?: (updated: Student) => Promise<void>;
  onPrintFinalReport: (studentId: string) => void;
  onUpdateKotaTanggal?: (nextKotaTanggal: string) => void;
  onUpdateKepalaSekolah?: (next: { nama: string; nip: string }) => void;
}

const DEFAULT_KOKURIKULER_TEMPLATE =
  'Pada semester ini, ananda menunjukkan capaian yang sangat baik dalam penguatan profil lulusan, yang ditunjukkan melalui kegiatan kokurikuler sekolah.\n' +
  'Pada dimensi kewargaan, ananda mahir dalam subdimensi kewargaan lokal.\n' +
  'Pada dimensi kreativitas, ananda mahir dalam subdimensi karya.\n' +
  'Pada dimensi komunikasi, ananda mahir dalam subdimensi membaca, menulis.';

export function FinalReportEditorView({
  students,
  selectedStudent,
  subjects,
  school,
  selectedClass,
  availableClasses,
  waliKelasAccounts = [],
  onSelectClass,
  onSelectStudent,
  onUpdateStudent,
  onSaveStudentNow,
  onPrintFinalReport,
  onUpdateKotaTanggal,
  onUpdateKepalaSekolah,
}: FinalReportEditorViewProps) {
  const [localKotaTanggal, setLocalKotaTanggal] = useState<string | null>(() =>
    onUpdateKotaTanggal ? null : loadKotaTanggalOverride()
  );
  const effectiveKotaTanggal = localKotaTanggal ?? school.kotaTanggal;

  function handleSaveKotaTanggal(nextKotaTanggal: string) {
    saveKotaTanggalOverride(nextKotaTanggal);
    if (onUpdateKotaTanggal) {
      setLocalKotaTanggal(null);
      onUpdateKotaTanggal(nextKotaTanggal);
    } else {
      setLocalKotaTanggal(nextKotaTanggal);
    }
  }
  const classStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    const targetCls = selectedClass.trim().toLowerCase();
    return students.filter((s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls);
  }, [students, selectedClass, school.kelas]);

  const activeStudent =
    classStudents.find((s) => s.id === selectedStudent?.id) ?? classStudents[0] ?? selectedStudent;

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showSubjectFilter, setShowSubjectFilter] = useState(false);
  const [autoSyncCompetency, setAutoSyncCompetency] = useState(true);

  const activeId = activeStudent?.id ?? '';
  useEffect(() => {
    setSavedNotice(false);
    setSaveError(null);
  }, [activeId]);

  const enrolledSet = useMemo(() => {
    const enrolled = activeStudent?.enrolledSubjectIds;
    if (!enrolled || enrolled.length === 0) {
      return new Set(subjects.map((s) => s.id));
    }
    return new Set(enrolled);
  }, [activeStudent?.enrolledSubjectIds, subjects]);

  const visibleSubjects = useMemo(
    () => subjects.filter((s) => enrolledSet.has(s.id)),
    [subjects, enrolledSet]
  );

  const groupedSubjects = useMemo(() => groupSubjects(visibleSubjects), [visibleSubjects]);

  const matchedWali = useMemo(() => {
    const cls = (activeStudent?.kelas || school.kelas || '').trim();
    return resolveWaliAccountForClass(
      waliKelasAccounts,
      cls,
      activeStudent?.tahunPelajaran || school.tahunPelajaran
    );
  }, [
    waliKelasAccounts,
    activeStudent?.kelas,
    activeStudent?.tahunPelajaran,
    school.kelas,
    school.tahunPelajaran,
  ]);

  const finalSummary = useMemo(() => {
    if (!activeStudent) {
      return {
        average: null,
        completedCount: 0,
        totalSubjects: visibleSubjects.length,
      };
    }
    let sum = 0;
    let count = 0;
    for (const subj of visibleSubjects) {
      const val = getFinalSubjectScore(activeStudent, subj.id);
      if (val !== null) {
        sum += val;
        count += 1;
      }
    }
    return {
      average: count > 0 ? sum / count : null,
      completedCount: count,
      totalSubjects: visibleSubjects.length,
    };
  }, [visibleSubjects, activeStudent]);

  if (!activeStudent) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
        <p className="text-sm font-medium text-slate-700">
          Belum ada siswa dipilih atau daftar siswa masih kosong.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Tambahkan siswa terlebih dahulu pada menu Daftar &amp; Rekap Siswa.
        </p>
      </div>
    );
  }

  const student = activeStudent;
  const effectiveWaliName = matchedWali?.fullName || school.waliKelasNama || '-';
  const effectiveWaliNip = matchedWali?.nip || school.waliKelasNip || '-';

  const ekskulRows: EkstrakurikulerItem[] = student.ekstrakurikuler ?? [];
  const totalAbsence =
    student.attendance.sakit + student.attendance.izin + student.attendance.tanpaKeterangan;

  function patchStudent(next: Student) {
    setSavedNotice(false);
    setSaveError(null);
    onUpdateStudent(next);
  }

  function buildMaterializedStudent(base: Student): Student {
    if (!autoSyncCompetency) return base;
    const nextNotes = { ...(base.competencyNotes ?? {}) };
    let changed = false;

    for (const subj of visibleSubjects) {
      const effectiveFinal = getFinalSubjectScore(base, subj.id);
      const currentNote = nextNotes[subj.id];
      const resolved = resolveCompetencyNote(
        subj.name,
        currentNote,
        effectiveFinal,
        school.kkmDefault
      );
      if (resolved && resolved !== (currentNote ?? '')) {
        nextNotes[subj.id] = resolved;
        changed = true;
      }
    }

    return changed ? { ...base, competencyNotes: nextNotes } : base;
  }

  async function handleSaveAll() {
    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    const payload = buildMaterializedStudent(student);
    if (payload !== student) {
      onUpdateStudent(payload);
    }
    try {
      if (onSaveStudentNow) {
        await onSaveStudentNow(payload);
      } else {
        onUpdateStudent(payload);
      }
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2800);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan rapor.');
    } finally {
      setSaving(false);
    }
  }

  function handleFinalScoreChange(subject: Subject, raw: string) {
    const normalized = raw.replace(',', '.').trim();
    const nextFinalScores = { ...(student.finalScores ?? {}) };
    if (normalized === '') {
      delete nextFinalScores[subject.id];
    } else {
      const parsed = Number(normalized);
      if (Number.isNaN(parsed)) return;
      nextFinalScores[subject.id] = Number(Math.max(0, Math.min(100, parsed)).toFixed(2));
    }

    const updatedCandidate: Student = {
      ...student,
      finalScores: nextFinalScores,
    };

    if (autoSyncCompetency) {
      const currentNote = student.competencyNotes?.[subject.id];
      if (isAutoCompetencyNote(subject.name, currentNote, school.kkmDefault)) {
        const nextFinal = getFinalSubjectScore(updatedCandidate, subject.id);
        const nextNotes = { ...(student.competencyNotes ?? {}) };
        if (nextFinal !== null) {
          nextNotes[subject.id] = suggestCompetencyNote(
            subject.name,
            nextFinal,
            school.kkmDefault,
            false
          );
        } else {
          delete nextNotes[subject.id];
        }
        updatedCandidate.competencyNotes = nextNotes;
      }
    }

    patchStudent(updatedCandidate);
  }

  function handleResetFinalScore(subject: Subject) {
    const nextFinalScores = { ...(student.finalScores ?? {}) };
    delete nextFinalScores[subject.id];
    const updatedCandidate: Student = {
      ...student,
      finalScores: nextFinalScores,
    };

    if (autoSyncCompetency) {
      const currentNote = student.competencyNotes?.[subject.id];
      if (isAutoCompetencyNote(subject.name, currentNote, school.kkmDefault)) {
        const nextFinal = getFinalSubjectScore(updatedCandidate, subject.id);
        const nextNotes = { ...(student.competencyNotes ?? {}) };
        if (nextFinal !== null) {
          nextNotes[subject.id] = suggestCompetencyNote(
            subject.name,
            nextFinal,
            school.kkmDefault,
            false
          );
        } else {
          delete nextNotes[subject.id];
        }
        updatedCandidate.competencyNotes = nextNotes;
      }
    }

    patchStudent(updatedCandidate);
  }

  function handleCompetencyChange(subjectId: string, value: string) {
    const nextNotes = { ...(student.competencyNotes ?? {}) };
    if (value === '') {
      delete nextNotes[subjectId];
    } else {
      nextNotes[subjectId] = value;
    }
    patchStudent({
      ...student,
      competencyNotes: nextNotes,
    });
  }

  function handleToggleEnrolledSubject(subjectId: string) {
    const nextSet = new Set(
      student.enrolledSubjectIds && student.enrolledSubjectIds.length > 0
        ? student.enrolledSubjectIds
        : subjects.map((s) => s.id)
    );
    if (nextSet.has(subjectId)) {
      if (nextSet.size <= 1) return;
      nextSet.delete(subjectId);
    } else {
      nextSet.add(subjectId);
    }
    const orderedIds = subjects.filter((s) => nextSet.has(s.id)).map((s) => s.id);
    patchStudent({
      ...student,
      enrolledSubjectIds: orderedIds,
    });
  }

  function handleAutoFillMissing() {
    const nextFinalScores = { ...(student.finalScores ?? {}) };
    const nextNotes = { ...(student.competencyNotes ?? {}) };

    for (const subj of visibleSubjects) {
      const effectiveScore = getFinalSubjectScore(student, subj.id);
      if (nextFinalScores[subj.id] === undefined && effectiveScore !== null) {
        nextFinalScores[subj.id] = effectiveScore;
      }
      if (
        !nextNotes[subj.id]?.trim() ||
        isAutoCompetencyNote(subj.name, nextNotes[subj.id], school.kkmDefault)
      ) {
        nextNotes[subj.id] = suggestCompetencyNote(subj.name, effectiveScore, school.kkmDefault, true);
      }
    }

    patchStudent({
      ...student,
      finalScores: nextFinalScores,
      competencyNotes: nextNotes,
      kokurikuler: student.kokurikuler?.trim()
        ? student.kokurikuler
        : DEFAULT_KOKURIKULER_TEMPLATE,
      catatan: student.catatan?.trim()
        ? student.catatan
        : suggestWaliKelasNote(finalSummary.average, totalAbsence),
    });
  }

  function handleAddEkskulRow() {
    if (ekskulRows.length >= 10) return;
    patchStudent({
      ...student,
      ekstrakurikuler: [...ekskulRows, { name: '', description: '' }],
    });
  }

  function handleUpdateEkskulRow(index: number, field: 'name' | 'description', value: string) {
    const updated = ekskulRows.map((row, idx) =>
      idx === index ? { ...row, [field]: value } : row
    );
    patchStudent({
      ...student,
      ekstrakurikuler: updated,
    });
  }

  function handleRemoveEkskulRow(index: number) {
    const updated = ekskulRows.filter((_, idx) => idx !== index);
    patchStudent({
      ...student,
      ekstrakurikuler: updated,
    });
  }

  let generalRowNo = 0;

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Class + Student Selection, KPIs & Save/Print Actions */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedClass}
              onChange={(e) => {
                const cls = e.target.value;
                onSelectClass(cls);
                const targetCls = cls.trim().toLowerCase();
                const firstInClass =
                  cls === 'ALL'
                    ? students[0]
                    : students.find(
                        (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls
                      );
                if (firstInClass) onSelectStudent(firstInClass.id);
              }}
              aria-label="Filter Kelas Rapor"
              className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            >
              <option value="ALL">Semua Kelas ({students.length})</option>
              {availableClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>

            <select
              value={student.id}
              onChange={(e) => onSelectStudent(e.target.value)}
              aria-label="Pilih Siswa Rapor"
              className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[250px]"
            >
              {(classStudents.length > 0 ? classStudents : students).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.kelas} · {s.nis}){s.lastInputByUsername ? ' • Personal' : ''}
                </option>
              ))}
            </select>

            {student.lastInputByUsername && (
              <span className="text-[11px] font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded px-2 py-1 whitespace-nowrap">
                Inputan Akun Personal: @{student.lastInputByUsername}
              </span>
            )}

            <div className="flex items-center gap-3 text-xs text-slate-500 pl-1">
              <span>
                Rata-rata Akhir:{' '}
                <strong className="font-mono-num text-slate-900">
                  {formatScore(finalSummary.average)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Mapel Rapor:{' '}
                <strong className="font-mono-num text-slate-900">
                  {finalSummary.completedCount}/{finalSummary.totalSubjects}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAutoFillMissing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-700" />
              Lengkapi Capaian &amp; Deskripsi
            </button>

            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                savedNotice
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-blue-800 text-white hover:bg-blue-900'
              }`}
            >
              {savedNotice ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              {saving ? 'Menyimpan...' : savedNotice ? 'Rapor Tersimpan' : 'Simpan Rapor'}
            </button>

            <button
              type="button"
              onClick={() => onPrintFinalReport(student.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak Rapor Jadi
            </button>
          </div>
        </div>

        {saveError && (
          <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
            {saveError}
          </div>
        )}
        {savedNotice && (
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="w-4 h-4" />
            Perubahan nilai jadi, capaian kompetensi, kokurikuler, dan catatan rapor telah disimpan.
          </div>
        )}
      </div>

      {/* Section 1: 2-Column Student & School Header (matches Image 1 & 2 top block) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Identitas Murid &amp; Informasi Rapor
            </h2>
            <p className="text-xs text-slate-500">
              Kosongkan kolom sekolah/alamat/fase/semester/tahun jika ingin mengikuti pengaturan
              sekolah utama.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowSubjectFilter((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <ListChecks className="w-3.5 h-3.5 text-blue-800" />
            {showSubjectFilter
              ? 'Tutup Pilihan Mapel'
              : `Pilih Mapel Rapor (${visibleSubjects.length}/${subjects.length})`}
          </button>
        </div>

        {showSubjectFilter && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800">
                Mata Pelajaran yang Ditampilkan di Rapor {student.name}
              </p>
              <button
                type="button"
                onClick={() =>
                  patchStudent({
                    ...student,
                    enrolledSubjectIds: subjects.map((s) => s.id),
                  })
                }
                className="text-xs font-medium text-blue-800 hover:underline"
              >
                Pilih Semua Mapel
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {subjects.map((subj) => {
                const checked = enrolledSet.has(subj.id);
                return (
                  <label
                    key={subj.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded cursor-pointer hover:border-blue-300"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleEnrolledSubject(subj.id)}
                      className="accent-blue-800"
                    />
                    <span className="truncate text-slate-800">{subj.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Left Header Column */}
          <div className="space-y-3">
            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-xs font-medium text-slate-600">Nama Murid</label>
              <input
                type="text"
                maxLength={120}
                value={student.name}
                onChange={(e) =>
                  patchStudent({ ...student, name: e.target.value.toUpperCase() })
                }
                className="px-3 py-1.5 text-sm font-medium uppercase border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-xs font-medium text-slate-600">NIS / NISN</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  maxLength={30}
                  value={student.nis}
                  placeholder="NIS"
                  onChange={(e) => patchStudent({ ...student, nis: e.target.value })}
                  className="px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
                <input
                  type="text"
                  maxLength={30}
                  value={student.nisn}
                  placeholder="NISN"
                  onChange={(e) => patchStudent({ ...student, nisn: e.target.value })}
                  className="px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-xs font-medium text-slate-600">Sekolah</label>
              <input
                type="text"
                maxLength={120}
                value={student.namaSekolah ?? ''}
                placeholder={school.namaSekolah}
                onChange={(e) =>
                  patchStudent({
                    ...student,
                    namaSekolah: e.target.value ? e.target.value.toUpperCase() : undefined,
                  })
                }
                className="px-3 py-1.5 text-sm uppercase border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-xs font-medium text-slate-600">Alamat</label>
              <input
                type="text"
                maxLength={200}
                value={student.alamatSekolah ?? ''}
                placeholder={school.alamatSekolah}
                onChange={(e) =>
                  patchStudent({
                    ...student,
                    alamatSekolah: e.target.value ? e.target.value.toUpperCase() : undefined,
                  })
                }
                className="px-3 py-1.5 text-sm uppercase border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
          </div>

          {/* Right Header Column */}
          <div className="space-y-3">
            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-xs font-medium text-slate-600">Kelas</label>
              <input
                type="text"
                maxLength={30}
                value={student.kelas}
                onChange={(e) => patchStudent({ ...student, kelas: e.target.value })}
                className="px-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-xs font-medium text-slate-600">Fase</label>
              <input
                type="text"
                maxLength={10}
                value={student.fase ?? ''}
                placeholder={school.fase}
                onChange={(e) =>
                  patchStudent({ ...student, fase: e.target.value || undefined })
                }
                className="px-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-xs font-medium text-slate-600">Semester</label>
              <input
                type="text"
                maxLength={10}
                value={student.semester ?? ''}
                placeholder={school.semester}
                onChange={(e) =>
                  patchStudent({ ...student, semester: e.target.value || undefined })
                }
                className="px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-xs font-medium text-slate-600">Tahun Ajaran</label>
              <input
                type="text"
                maxLength={20}
                value={student.tahunPelajaran ?? ''}
                placeholder={school.tahunPelajaran}
                onChange={(e) =>
                  patchStudent({ ...student, tahunPelajaran: e.target.value || undefined })
                }
                className="px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Final Grades & Competency Table (No | Mata Pelajaran | Nilai Akhir | Capaian Kompetensi) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Nilai Akhir &amp; Capaian Kompetensi per Mata Pelajaran
            </h3>
            <p className="text-xs text-slate-500">
              Capaian Kompetensi terisi otomatis sesuai nilai yang diinput (tetap bisa diedit
              manual kapan saja).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 shrink-0">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSyncCompetency}
                onChange={(e) => setAutoSyncCompetency(e.target.checked)}
                className="accent-blue-800 rounded"
              />
              Otomatis isi Capaian sesuai nilai
            </label>
            <span className="text-xs text-slate-500 font-mono-num">
              KKTP: {school.kkmDefault}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                <th className="py-2.5 px-3 w-12 text-center border-r border-slate-200">No</th>
                <th className="py-2.5 px-4 w-[240px] border-r border-slate-200">
                  Mata Pelajaran
                </th>
                <th className="py-2.5 px-3 w-[150px] text-center border-r border-slate-200">
                  Nilai Akhir
                </th>
                <th className="py-2.5 px-4 min-w-[340px]">Capaian Kompetensi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {groupedSubjects.map((grp) => {
                const isChoiceGroup = grp.group.toLowerCase().includes('pilihan');
                let choiceNo = 0;

                return (
                  <Fragment key={grp.group}>
                    <tr className="bg-slate-50/90">
                      <td
                        colSpan={4}
                        className="py-2 px-4 text-xs font-bold text-slate-900 border-b border-slate-200"
                      >
                        {grp.group}
                      </td>
                    </tr>
                    {grp.items.map((subj) => {
                      const no = isChoiceGroup ? ++choiceNo : ++generalRowNo;
                      const sumatifAvg = calculateSubjectAverage(student.scores[subj.id]);
                      const hasOverride =
                        typeof student.finalScores?.[subj.id] === 'number' &&
                        !Number.isNaN(student.finalScores[subj.id]);
                      const effectiveFinal = getFinalSubjectScore(student, subj.id);
                      const belowKkm =
                        effectiveFinal !== null && effectiveFinal < school.kkmDefault;
                      const storedCompetency = student.competencyNotes?.[subj.id] ?? '';
                      const isAutoSynced =
                        autoSyncCompetency &&
                        isAutoCompetencyNote(subj.name, storedCompetency, school.kkmDefault);
                      const competencyValue = autoSyncCompetency
                        ? resolveCompetencyNote(
                            subj.name,
                            storedCompetency,
                            effectiveFinal,
                            school.kkmDefault
                          )
                        : storedCompetency;
                      const isManualCustom =
                        Boolean(storedCompetency.trim()) &&
                        !isAutoCompetencyNote(subj.name, storedCompetency, school.kkmDefault);

                      return (
                        <tr key={subj.id} className="align-top hover:bg-slate-50/40">
                          <td className="py-3 px-3 text-center font-mono-num text-xs text-slate-600 border-r border-slate-200">
                            {no}
                          </td>

                          <td className="py-3 px-4 border-r border-slate-200">
                            <p className="font-medium text-slate-900 leading-snug">{subj.name}</p>
                            <p className="mt-1 text-[11px] text-slate-500 font-mono-num">
                              Rerata Sumatif: {formatScore(sumatifAvg)}
                            </p>
                          </td>

                          <td className="py-3 px-3 border-r border-slate-200">
                            <div className="flex flex-col items-center gap-1.5">
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                max={100}
                                value={hasOverride ? student.finalScores![subj.id] : ''}
                                placeholder={
                                  sumatifAvg !== null ? String(Math.round(sumatifAvg)) : '-'
                                }
                                onChange={(e) => handleFinalScoreChange(subj, e.target.value)}
                                aria-label={`Nilai Akhir ${subj.name}`}
                                className={`w-24 px-2.5 py-1.5 text-center text-sm font-semibold font-mono-num border rounded-md focus:outline-none focus:border-blue-700 ${
                                  belowKkm
                                    ? 'text-red-700 border-red-200 bg-red-50/40'
                                    : 'text-slate-900 border-slate-200 bg-white'
                                }`}
                              />
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="text-slate-500">
                                  {hasOverride
                                    ? 'Manual'
                                    : effectiveFinal !== null
                                      ? `Otomatis (${formatFinalScore(effectiveFinal)})`
                                      : 'Belum ada'}
                                </span>
                                {hasOverride && (
                                  <button
                                    type="button"
                                    onClick={() => handleResetFinalScore(subj)}
                                    title="Kembalikan ke rata-rata sumatif"
                                    className="text-blue-700 hover:text-blue-900 inline-flex items-center gap-0.5"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <div className="space-y-1.5">
                              <textarea
                                rows={3}
                                maxLength={1000}
                                value={competencyValue}
                                onChange={(e) =>
                                  handleCompetencyChange(subj.id, e.target.value)
                                }
                                placeholder={`Masukkan Nilai Akhir atau nilai sumatif agar Capaian Kompetensi ${subj.name} terisi otomatis...`}
                                className="w-full px-3 py-2 text-xs leading-relaxed text-slate-900 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                                <span>
                                  {isManualCustom ? (
                                    <>
                                      Diedit manual ·{' '}
                                      <span className="font-mono-num">
                                        {competencyValue.length}/1000
                                      </span>
                                    </>
                                  ) : isAutoSynced && effectiveFinal !== null ? (
                                    <>
                                      Otomatis dari nilai{' '}
                                      <strong className="font-mono-num text-slate-700">
                                        {formatFinalScore(effectiveFinal)}
                                      </strong>{' '}
                                      · {getCompetencyLevelLabel(effectiveFinal, school.kkmDefault)} ·{' '}
                                      <span className="font-mono-num">
                                        {competencyValue.length}/1000
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      Menunggu input nilai ·{' '}
                                      <span className="font-mono-num">
                                        {competencyValue.length}/1000
                                      </span>
                                    </>
                                  )}
                                </span>
                                {(isManualCustom || effectiveFinal === null || !autoSyncCompetency) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCompetencyChange(
                                        subj.id,
                                        suggestCompetencyNote(
                                          subj.name,
                                          effectiveFinal,
                                          school.kkmDefault,
                                          true
                                        )
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-blue-800 hover:underline font-medium whitespace-nowrap"
                                  >
                                    <Sparkles className="w-3 h-3" />
                                    {effectiveFinal !== null
                                      ? 'Isi Otomatis dari Nilai'
                                      : 'Buat Templat Capaian'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 3: Kokurikuler (matches Image 1 bottom section) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Kokurikuler</h3>
            <p className="text-xs text-slate-500">
              Isi capaian kegiatan kokurikuler dan penguatan dimensi profil lulusan siswa.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              patchStudent({
                ...student,
                kokurikuler: DEFAULT_KOKURIKULER_TEMPLATE,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-700" />
            Isi Templat Kokurikuler
          </button>
        </div>

        <textarea
          rows={4}
          maxLength={1500}
          value={student.kokurikuler ?? ''}
          onChange={(e) =>
            patchStudent({
              ...student,
              kokurikuler: e.target.value,
            })
          }
          placeholder="Contoh: Pada semester ini, ananda menunjukkan capaian yang sangat baik dalam penguatan profil lulusan..."
          className="w-full px-3 py-2 text-sm leading-relaxed border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
        />
        <p className="text-[11px] font-mono-num text-slate-500">
          {(student.kokurikuler ?? '').length}/1500 karakter
        </p>
      </div>

      {/* Section 4: Ekstrakurikuler (matches Image 2 top table: No | Ekstrakurikuler | Keterangan) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Ekstrakurikuler</h3>
            <p className="text-xs text-slate-500">
              Tambahkan kegiatan ekstrakurikuler dan keterangan capaian siswa (maksimal 10 baris).
            </p>
          </div>
          <button
            type="button"
            disabled={ekskulRows.length >= 10}
            onClick={handleAddEkskulRow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Ekstrakurikuler
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                <th className="py-2.5 px-3 w-12 text-center border-r border-slate-200">No</th>
                <th className="py-2.5 px-4 w-[280px] border-r border-slate-200">Ekstrakurikuler</th>
                <th className="py-2.5 px-4">Keterangan</th>
                <th className="py-2.5 px-3 w-14 text-center">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {ekskulRows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-5 px-4 text-center text-xs text-slate-500">
                    Belum ada data ekstrakurikuler. Klik &ldquo;Tambah Ekstrakurikuler&rdquo; untuk
                    menambahkan baris (saat dicetak tetap menampilkan tabel kosong rapi seperti
                    rapor resmi).
                  </td>
                </tr>
              ) : (
                ekskulRows.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-3 text-center font-mono-num text-xs text-slate-600 border-r border-slate-200">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200">
                      <input
                        type="text"
                        maxLength={120}
                        value={row.name}
                        onChange={(e) => handleUpdateEkskulRow(idx, 'name', e.target.value)}
                        placeholder="Contoh: Pramuka / Paskibra / PMR"
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        maxLength={300}
                        value={row.description}
                        onChange={(e) =>
                          handleUpdateEkskulRow(idx, 'description', e.target.value)
                        }
                        placeholder="Contoh: Sangat Baik, aktif mengikuti kegiatan latihan rutin."
                        className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveEkskulRow(idx)}
                        title="Hapus baris"
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 5: Side-by-Side Ketidakhadiran & Catatan Wali Kelas (matches Image 2) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Ketidakhadiran</h3>
          <div className="space-y-2.5">
            <div className="grid grid-cols-[140px_1fr_auto] items-center gap-2">
              <label className="text-xs font-medium text-slate-700">Sakit</label>
              <input
                type="number"
                min={0}
                max={365}
                value={student.attendance.sakit}
                onChange={(e) =>
                  patchStudent({
                    ...student,
                    attendance: {
                      ...student.attendance,
                      sakit: Math.max(0, Math.min(365, Math.floor(Number(e.target.value) || 0))),
                    },
                  })
                }
                className="px-2.5 py-1.5 text-sm font-mono-num text-right border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
              <span className="text-xs text-slate-500">hari</span>
            </div>

            <div className="grid grid-cols-[140px_1fr_auto] items-center gap-2">
              <label className="text-xs font-medium text-slate-700">Izin</label>
              <input
                type="number"
                min={0}
                max={365}
                value={student.attendance.izin}
                onChange={(e) =>
                  patchStudent({
                    ...student,
                    attendance: {
                      ...student.attendance,
                      izin: Math.max(0, Math.min(365, Math.floor(Number(e.target.value) || 0))),
                    },
                  })
                }
                className="px-2.5 py-1.5 text-sm font-mono-num text-right border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
              <span className="text-xs text-slate-500">hari</span>
            </div>

            <div className="grid grid-cols-[140px_1fr_auto] items-center gap-2">
              <label className="text-xs font-medium text-slate-700">Tanpa Keterangan</label>
              <input
                type="number"
                min={0}
                max={365}
                value={student.attendance.tanpaKeterangan}
                onChange={(e) =>
                  patchStudent({
                    ...student,
                    attendance: {
                      ...student.attendance,
                      tanpaKeterangan: Math.max(
                        0,
                        Math.min(365, Math.floor(Number(e.target.value) || 0))
                      ),
                    },
                  })
                }
                className="px-2.5 py-1.5 text-sm font-mono-num text-right border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
              <span className="text-xs text-slate-500">hari</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Catatan Wali Kelas</h3>
            <button
              type="button"
              onClick={() =>
                patchStudent({
                  ...student,
                  catatan: suggestWaliKelasNote(finalSummary.average, totalAbsence),
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-700" />
              Buat Saran Catatan
            </button>
          </div>
          <textarea
            rows={4}
            maxLength={500}
            value={student.catatan}
            onChange={(e) => patchStudent({ ...student, catatan: e.target.value })}
            placeholder="Tulis catatan wali kelas untuk siswa..."
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
          />
          <p className="text-[11px] font-mono-num text-slate-500">
            {(student.catatan ?? '').length}/500 karakter
          </p>
        </div>
      </div>

      {/* Section 6: Tanggapan Orang Tua & Signatories Info */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Tanggapan Orang Tua/Wali Murid
            </h3>
            <span className="text-[11px] font-mono-num text-slate-500">
              {(student.tanggapanOrangTua ?? '').length}/500 karakter
            </span>
          </div>
          <textarea
            rows={3}
            maxLength={500}
            value={student.tanggapanOrangTua ?? ''}
            onChange={(e) =>
              patchStudent({ ...student, tanggapanOrangTua: e.target.value })
            }
            placeholder="Opsional — kosongkan jika kolom tanggapan akan diisi tulisan tangan saat rapor dicetak."
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
          />
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
            <KotaTanggalEditor
              value={effectiveKotaTanggal}
              onSave={handleSaveKotaTanggal}
            />
            <span>
              Wali Kelas:{' '}
              <strong className="text-slate-900">{effectiveWaliName}</strong> (NIP{' '}
              <span className="font-mono-num">{effectiveWaliNip}</span>)
            </span>
            {onUpdateKepalaSekolah ? (
              <KepalaSekolahEditor
                nama={school.kepalaSekolahNama}
                nip={school.kepalaSekolahNip}
                onSave={onUpdateKepalaSekolah}
              />
            ) : (
              <span>
                Kepala Sekolah:{' '}
                <strong className="text-slate-900">{school.kepalaSekolahNama}</strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Perubahan Rapor'}
            </button>
            <button
              type="button"
              onClick={() => onPrintFinalReport(student.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Pratinjau &amp; Cetak
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
