import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileEdit,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { REPORT_FONT_SIZE_OPTIONS } from '../constants/defaultData';
import { SchoolConfig, Student, Subject, WaliKelasAccount } from '../types/sas';
import {
  K13_EKSKUL_PREDICATE_OPTIONS,
  K13_GROUP_LABELS,
  K13_KENAIKAN_PRESETS,
  K13_PREDICATE_OPTIONS,
  K13GroupKey,
  K13ReportMeta,
  computeK13Intervals,
  createDefaultK13Meta,
  getDefaultK13KenaikanKelas,
  getK13Predicate,
  isK13SemesterDua,
  loadK13ReportMeta,
  saveK13ReportMeta,
  suggestK13Description,
} from '../utils/k13ReportMeta';
import { printReportDirectly } from '../utils/directPrint';
import { resolveWaliAccountForClass } from '../utils/semesterFilter';
import { PrintableK13ReportSheet } from './PrintableK13ReportSheet';

interface FormatK13ViewProps {
  students: Student[];
  subjects: Subject[];
  school: SchoolConfig;
  selectedClass: string;
  availableClasses: string[];
  waliKelasAccounts?: WaliKelasAccount[];
  onCreateStudentReport: (studentData: Omit<Student, 'id'>) => Promise<Student>;
  onSaveExistingStudent: (student: Student) => Promise<void>;
}

type ViewMode = 'edit' | 'preview';

export function FormatK13View({
  students,
  subjects,
  school,
  selectedClass,
  availableClasses,
  waliKelasAccounts = [],
  onCreateStudentReport,
  onSaveExistingStudent,
}: FormatK13ViewProps) {
  const defaultKelas =
    selectedClass !== 'ALL' ? selectedClass : availableClasses[0] || school.kelas || 'XI IPS 1';

  const classStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    return students.filter(
      (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === selectedClass.trim().toLowerCase()
    );
  }, [students, selectedClass, school.kelas]);

  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    () => classStudents[0]?.id ?? students[0]?.id ?? ''
  );
  const [isNewStudent, setIsNewStudent] = useState<boolean>(students.length === 0);
  const [viewMode, setViewMode] = useState<ViewMode>('edit');

  const activeStudent = useMemo(() => {
    if (isNewStudent) return undefined;
    return (
      students.find((s) => s.id === selectedStudentId) ??
      classStudents[0] ??
      students[0]
    );
  }, [isNewStudent, students, classStudents, selectedStudentId]);

  const [studentDraft, setStudentDraft] = useState<Student>(() => {
    const base = activeStudent;
    if (base) return { ...base };
    return {
      id: '',
      name: '',
      nis: '',
      nisn: '',
      kelas: defaultKelas,
      namaSekolah: school.namaSekolah,
      alamatSekolah: school.alamatSekolah,
      fase: school.fase || 'F',
      semester: school.semester || '1',
      tahunPelajaran: school.tahunPelajaran,
      scores: {},
      enrolledSubjectIds: subjects.map((s) => s.id),
      attendance: { sakit: 0, izin: 0, tanpaKeterangan: 0 },
      catatan: '',
      ekstrakurikuler: [],
      tanggapanOrangTua: '',
    };
  });

  const [meta, setMeta] = useState<K13ReportMeta>(() =>
    loadK13ReportMeta(activeStudent, school, subjects)
  );

  // Print controls
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [fontSize, setFontSize] = useState<number>(10);
  const [startPageNumber, setStartPageNumber] = useState<number>(3);
  const [showQrSignatures, setShowQrSignatures] = useState<boolean>(false);
  const [showParentSignLine, setShowParentSignLine] = useState<boolean>(true);
  const [showWaliName, setShowWaliName] = useState<boolean>(true);

  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const printContainerRef = useRef<HTMLDivElement | null>(null);

  // Sync draft when switching selected student
  const loadedKeyRef = useRef<string>('');
  useEffect(() => {
    const nextKey = isNewStudent
      ? '__NEW__'
      : `${activeStudent?.id ?? ''}__${school.semester}__${school.tahunPelajaran}`;
    if (loadedKeyRef.current === nextKey) return;
    loadedKeyRef.current = nextKey;

    if (isNewStudent) {
      setStudentDraft({
        id: '',
        name: '',
        nis: '',
        nisn: '',
        kelas: defaultKelas,
        namaSekolah: school.namaSekolah,
        alamatSekolah: school.alamatSekolah,
        fase: school.fase || 'F',
        semester: school.semester || '1',
        tahunPelajaran: school.tahunPelajaran,
        scores: {},
        enrolledSubjectIds: subjects.map((s) => s.id),
        attendance: { sakit: 0, izin: 0, tanpaKeterangan: 0 },
        catatan: '',
        ekstrakurikuler: [],
        tanggapanOrangTua: '',
      });
      setMeta(createDefaultK13Meta(undefined, school, subjects));
      return;
    }

    if (activeStudent) {
      setStudentDraft({ ...activeStudent });
      setMeta(loadK13ReportMeta(activeStudent, school, subjects));
    }
  }, [isNewStudent, activeStudent, school, subjects, defaultKelas]);

  const intervals = useMemo(
    () => computeK13Intervals(meta.kkm, meta.cMin, meta.intervalStep),
    [meta.kkm, meta.cMin, meta.intervalStep]
  );

  const effectiveSchool = useMemo<SchoolConfig>(() => {
    const targetClass = (studentDraft.kelas || school.kelas || '').trim();
    const targetYear = studentDraft.tahunPelajaran || school.tahunPelajaran;
    const matchedWali = resolveWaliAccountForClass(waliKelasAccounts, targetClass, targetYear);
    return {
      ...school,
      kotaTanggal: meta.kotaTanggal?.trim() || school.kotaTanggal,
      ...(matchedWali
        ? {
            waliKelasNama: matchedWali.fullName || school.waliKelasNama,
            waliKelasNip: matchedWali.nip || school.waliKelasNip,
          }
        : {}),
    };
  }, [school, waliKelasAccounts, studentDraft.kelas, studentDraft.tahunPelajaran, meta.kotaTanggal]);

  function handleSelectExistingStudent(id: string) {
    setIsNewStudent(false);
    setSelectedStudentId(id);
    setNotice(null);
    setErrorMsg(null);
  }

  function handleStartNewStudent() {
    setIsNewStudent(true);
    setSelectedStudentId('');
    setViewMode('edit');
    setNotice(null);
    setErrorMsg(null);
  }

  function handleUpdateSkill(
    id: string,
    patch: Partial<{ name: string; score: number | undefined; predicate: string; description: string }>
  ) {
    setMeta((prev) => {
      const iv = computeK13Intervals(prev.kkm, prev.cMin, prev.intervalStep);
      return {
        ...prev,
        skills: prev.skills.map((item) => {
          if (item.id !== id) return item;
          const next = { ...item, ...patch };
          if ('score' in patch && !('predicate' in patch)) {
            next.predicate = getK13Predicate(patch.score, iv);
          }
          return next;
        }),
      };
    });
  }

  function handleAddSkill(group: K13GroupKey) {
    setMeta((prev) => ({
      ...prev,
      skills: [
        ...prev.skills,
        {
          id: `k13_sub_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          group,
          name: '',
          predicate: '',
          description: '',
        },
      ],
    }));
  }

  function handleRemoveSkill(id: string) {
    setMeta((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s.id !== id),
    }));
  }

  function handleAutoFillAllPredicatesAndDescriptions() {
    setMeta((prev) => {
      const iv = computeK13Intervals(prev.kkm, prev.cMin, prev.intervalStep);
      return {
        ...prev,
        skills: prev.skills.map((item) => {
          if (typeof item.score !== 'number' || !Number.isFinite(item.score)) return item;
          return {
            ...item,
            predicate: getK13Predicate(item.score, iv),
            description:
              item.description.trim() || suggestK13Description(item.name, item.score, iv),
          };
        }),
      };
    });
    setNotice('Predikat dan deskripsi kosong otomatis diisi berdasarkan KKM & nilai.');
  }

  function handleResetTemplate() {
    const fresh = createDefaultK13Meta(activeStudent, school, subjects);
    setMeta(fresh);
    setNotice('Daftar mata pelajaran Kelompok A, B, dan C dikembalikan ke templat default.');
  }

  function handleChangeKkm(nextKkmRaw: string) {
    const val = Math.max(0, Math.min(100, Math.round(Number(nextKkmRaw) || 0)));
    const nextIv = computeK13Intervals(val);
    setMeta((prev) => ({
      ...prev,
      kkm: val,
      cMin: nextIv.cMin,
      intervalStep: nextIv.bMin - nextIv.cMin,
      skills: prev.skills.map((s) =>
        typeof s.score === 'number'
          ? { ...s, predicate: getK13Predicate(s.score, nextIv) }
          : s
      ),
    }));
  }

  function handleChangeIntervalParams(cMinRaw?: number, stepRaw?: number) {
    setMeta((prev) => {
      const nextCMin = cMinRaw ?? prev.cMin;
      const nextStep = stepRaw ?? prev.intervalStep;
      const nextIv = computeK13Intervals(prev.kkm, nextCMin, nextStep);
      return {
        ...prev,
        cMin: nextIv.cMin,
        intervalStep: nextIv.bMin - nextIv.cMin,
        skills: prev.skills.map((s) =>
          typeof s.score === 'number'
            ? { ...s, predicate: getK13Predicate(s.score, nextIv) }
            : s
        ),
      };
    });
  }

  async function handleSaveAll(): Promise<Student | null> {
    const cleanName = studentDraft.name.trim();
    if (!cleanName) {
      setErrorMsg('Nama siswa wajib diisi sebelum menyimpan.');
      return null;
    }

    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const syncedEkskul = meta.ekskul
        .filter((e) => e.name.trim() || e.description.trim())
        .map((e) => ({ name: e.name.trim(), description: e.description.trim() }));

      const nextAttendance = {
        sakit: Math.max(0, Math.floor(Number(meta.sakit) || 0)),
        izin: Math.max(0, Math.floor(Number(meta.izin) || 0)),
        tanpaKeterangan: Math.max(0, Math.floor(Number(meta.tanpaKeterangan) || 0)),
      };

      const cleanDraft: Omit<Student, 'id'> = {
        name: cleanName,
        nis: studentDraft.nis.trim(),
        nisn: studentDraft.nisn.trim(),
        kelas: studentDraft.kelas.trim() || defaultKelas,
        namaSekolah: studentDraft.namaSekolah?.trim() || school.namaSekolah,
        alamatSekolah: studentDraft.alamatSekolah?.trim() || school.alamatSekolah,
        fase: studentDraft.fase?.trim() || school.fase || 'F',
        semester: studentDraft.semester?.trim() || school.semester || '1',
        tahunPelajaran: studentDraft.tahunPelajaran?.trim() || school.tahunPelajaran,
        scores: studentDraft.scores ?? {},
        finalScores: studentDraft.finalScores,
        competencyNotes: studentDraft.competencyNotes,
        enrolledSubjectIds:
          studentDraft.enrolledSubjectIds && studentDraft.enrolledSubjectIds.length > 0
            ? studentDraft.enrolledSubjectIds
            : subjects.map((s) => s.id),
        attendance: nextAttendance,
        catatan: meta.catatanWali.trim(),
        kokurikuler: studentDraft.kokurikuler,
        ekstrakurikuler: syncedEkskul,
        tanggapanOrangTua: meta.tanggapanOrangTua.trim(),
      };

      let savedStudent: Student;
      if (isNewStudent || !studentDraft.id) {
        savedStudent = await onCreateStudentReport(cleanDraft);
        setIsNewStudent(false);
        setSelectedStudentId(savedStudent.id);
        setStudentDraft(savedStudent);
        loadedKeyRef.current = `${savedStudent.id}__${school.semester}__${school.tahunPelajaran}`;
      } else {
        savedStudent = { ...studentDraft, ...cleanDraft, id: studentDraft.id };
        await onSaveExistingStudent(savedStudent);
        setStudentDraft(savedStudent);
      }

      saveK13ReportMeta(
        savedStudent.id,
        savedStudent.semester || school.semester,
        savedStudent.tahunPelajaran || school.tahunPelajaran,
        {
          ...meta,
          sakit: nextAttendance.sakit,
          izin: nextAttendance.izin,
          tanpaKeterangan: nextAttendance.tanpaKeterangan,
        }
      );

      setNotice(`Data format eRapor K13 untuk ${savedStudent.name} berhasil disimpan.`);
      return savedStudent;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data eRapor K13.');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function handlePrintNow() {
    setViewMode('preview');
    window.setTimeout(() => {
      const container = printContainerRef.current;
      if (container) {
        printReportDirectly({
          container,
          title: `eRapor K13 - ${studentDraft.name || 'Siswa'} (${studentDraft.kelas || school.kelas})`,
          paperSize,
        });
      }
    }, 120);
  }

  async function handleExportPdf() {
    setExportingPdf(true);
    setErrorMsg(null);
    try {
      const { exportK13VectorPdf } = await import('../utils/k13PdfExport');
      await exportK13VectorPdf({
        student: studentDraft,
        school: effectiveSchool,
        meta,
        paperSize,
        startPageNumber,
        showQrSignatures,
        showParentSignLine,
        showWaliName,
      });
      setNotice(`PDF eRapor K13 (${paperSize}) berhasil diunduh.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? `Gagal mengunduh PDF: ${err.message}` : 'Gagal mengunduh PDF.');
    } finally {
      setExportingPdf(false);
    }
  }

  const groupKeys: K13GroupKey[] = ['A', 'B', 'C'];
  const previewStudent: Student = {
    ...studentDraft,
    attendance: {
      sakit: meta.sakit,
      izin: meta.izin,
      tanpaKeterangan: meta.tanpaKeterangan,
    },
    catatan: meta.catatanWali,
    tanggapanOrangTua: meta.tanggapanOrangTua,
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <select
              value={isNewStudent ? '__NEW__' : activeStudent?.id ?? ''}
              onChange={(e) => {
                if (e.target.value === '__NEW__') {
                  handleStartNewStudent();
                } else {
                  handleSelectExistingStudent(e.target.value);
                }
              }}
              aria-label="Pilih Siswa Format eRapor K13"
              className="px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-700 min-w-[230px]"
            >
              <option value="__NEW__">+ Tambah Siswa Baru</option>
              {classStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.kelas || school.kelas} · {s.nis || '-'})
                </option>
              ))}
              {selectedClass !== 'ALL' &&
                students
                  .filter((s) => !classStudents.some((cs) => cs.id === s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.kelas || '-'} · {s.nis || '-'})
                    </option>
                  ))}
            </select>

            <button
              type="button"
              onClick={handleStartNewStudent}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5 text-blue-800" />
              Siswa Baru
            </button>

            <div className="inline-flex p-0.5 bg-slate-100 border border-slate-200 rounded-md">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  viewMode === 'edit'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileEdit className="w-3.5 h-3.5 text-blue-800" />
                Input &amp; Edit
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  viewMode === 'preview'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5 text-blue-800" />
                Pratinjau (Hal {startPageNumber}–{startPageNumber + 1})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {saving ? 'Menyimpan...' : 'Simpan Data'}
            </button>
            <button
              type="button"
              onClick={() => void handlePrintNow()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Unduh PDF
            </button>
          </div>
        </div>

        {/* Print options row */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700">
          <label className="inline-flex items-center gap-1.5">
            <span>Kertas:</span>
            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value === 'F4' ? 'F4' : 'A4')}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs font-medium"
            >
              <option value="A4">A4 (210 × 297 mm)</option>
              <option value="F4">F4 (215 × 330 mm)</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5">
            <span>Huruf:</span>
            <select
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value) || 10)}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs font-medium"
            >
              {REPORT_FONT_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} pt
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5">
            <span>Mulai Hal:</span>
            <input
              type="number"
              min={1}
              max={20}
              value={startPageNumber}
              onChange={(e) =>
                setStartPageNumber(Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 3))))
              }
              className="w-14 px-2 py-1 border border-slate-200 rounded bg-white text-xs font-mono-num"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showQrSignatures}
              onChange={(e) => setShowQrSignatures(e.target.checked)}
              className="accent-blue-800"
            />
            QR Tanda Tangan
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showParentSignLine}
              onChange={(e) => setShowParentSignLine(e.target.checked)}
              className="accent-blue-800"
            />
            Garis Orang Tua
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showWaliName}
              onChange={(e) => setShowWaliName(e.target.checked)}
              className="accent-blue-800"
            />
            Nama Wali Kelas
          </label>
        </div>

        {notice && (
          <div className="p-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
            {errorMsg}
          </div>
        )}
      </div>

      {/* EDIT MODE */}
      {viewMode === 'edit' && (
        <div className="no-print space-y-5">
          {/* 1. Identitas & Pengaturan KKM */}
          <div className="grid grid-cols-1 xl:grid-cols-[1.45fr_1fr] gap-5">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Identitas Siswa &amp; Header eRapor K13
                </h2>
                <span className="text-[11px] font-medium text-blue-900 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                  Wali Kelas: {effectiveSchool.waliKelasNama || '-'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">Nama Lengkap Siswa *</span>
                  <input
                    type="text"
                    value={studentDraft.name}
                    onChange={(e) => setStudentDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Contoh: FERLIN"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 uppercase"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Kelas</span>
                  <input
                    type="text"
                    value={studentDraft.kelas}
                    onChange={(e) => setStudentDraft((p) => ({ ...p, kelas: e.target.value }))}
                    placeholder="XI IPS 1"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Nomor Induk (NIS)</span>
                  <input
                    type="text"
                    value={studentDraft.nis}
                    onChange={(e) => setStudentDraft((p) => ({ ...p, nis: e.target.value }))}
                    placeholder="11478"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 font-mono-num"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">NISN</span>
                  <input
                    type="text"
                    value={studentDraft.nisn}
                    onChange={(e) => setStudentDraft((p) => ({ ...p, nisn: e.target.value }))}
                    placeholder="0029086425"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 font-mono-num"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Semester</span>
                  <select
                    value={studentDraft.semester || school.semester || '1'}
                    onChange={(e) => setStudentDraft((p) => ({ ...p, semester: e.target.value }))}
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    <option value="1">1 (Satu)</option>
                    <option value="2">2 (Dua)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Tahun Pelajaran</span>
                  <input
                    type="text"
                    value={studentDraft.tahunPelajaran || school.tahunPelajaran}
                    onChange={(e) =>
                      setStudentDraft((p) => ({ ...p, tahunPelajaran: e.target.value }))
                    }
                    placeholder="2020/2021"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 font-mono-num"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">Kota &amp; Tanggal Tanda Tangan</span>
                  <input
                    type="text"
                    value={meta.kotaTanggal ?? school.kotaTanggal}
                    onChange={(e) => setMeta((p) => ({ ...p, kotaTanggal: e.target.value }))}
                    placeholder="Pasuruan, 23 Desember 2020"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-900">
                KKM &amp; Tabel Interval Predikat
              </h2>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">KKM</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={meta.kkm}
                    onChange={(e) => handleChangeKkm(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Batas Awal C</span>
                  <input
                    type="number"
                    min={1}
                    max={97}
                    value={intervals.cMin}
                    onChange={(e) =>
                      handleChangeIntervalParams(Number(e.target.value) || intervals.cMin, undefined)
                    }
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Rentang</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={intervals.bMin - intervals.cMin}
                    onChange={(e) =>
                      handleChangeIntervalParams(
                        undefined,
                        Math.max(1, Number(e.target.value) || 9)
                      )
                    }
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-slate-300 text-center text-xs">
                  <thead>
                    <tr className="bg-slate-50 font-semibold text-slate-700">
                      <th className="border border-slate-300 px-2 py-1">D</th>
                      <th className="border border-slate-300 px-2 py-1">C</th>
                      <th className="border border-slate-300 px-2 py-1">B</th>
                      <th className="border border-slate-300 px-2 py-1">A</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="font-mono-num text-slate-800">
                      <td className="border border-slate-300 px-2 py-1.5">&lt; {intervals.cMin}</td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        {intervals.cMin}–{intervals.bMin - 1}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        {intervals.bMin}–{intervals.aMin - 1}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        &gt;= {intervals.aMin}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500">
                Nilai KKM default 70 memakai interval C ≥ 72, B ≥ 81, A ≥ 90 sesuai format yang
                diunggah. Predikat dihitung otomatis saat nilai diisi.
              </p>
            </div>
          </div>

          {/* 2. C. KETERAMPILAN */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  C. Keterampilan (Kelompok A, B, dan C)
                </h2>
                <p className="text-xs text-slate-500">
                  Sesuai halaman {startPageNumber} eRapor SMA · KKM = {intervals.kkm}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAutoFillAllPredicatesAndDescriptions}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Otomatis Predikat &amp; Deskripsi
                </button>
                <button
                  type="button"
                  onClick={handleResetTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Muat Ulang Templat
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-200">
              {groupKeys.map((group) => {
                const items = meta.skills.filter((s) => s.group === group);
                return (
                  <div key={group} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-blue-900">
                        {K13_GROUP_LABELS[group]} ({items.length} Mapel)
                      </h3>
                      <button
                        type="button"
                        onClick={() => handleAddSkill(group)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100"
                      >
                        <Plus className="w-3 h-3" />
                        Tambah Mapel
                      </button>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 text-slate-600 font-semibold border-y border-slate-200">
                            <th className="py-2 px-2 w-10 text-center">No</th>
                            <th className="py-2 px-2 min-w-[200px] text-left">Mata Pelajaran</th>
                            <th className="py-2 px-2 w-20 text-center">Nilai</th>
                            <th className="py-2 px-2 w-20 text-center">Predikat</th>
                            <th className="py-2 px-2 min-w-[260px] text-left">Deskripsi Keterampilan</th>
                            <th className="py-2 px-2 w-10 text-center" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {items.map((item, idx) => (
                            <tr key={item.id} className="align-top hover:bg-slate-50/50">
                              <td className="py-2.5 px-2 text-center font-mono-num text-slate-500">
                                {idx + 1}
                              </td>
                              <td className="py-1.5 px-1.5">
                                <input
                                  type="text"
                                  value={item.name}
                                  onChange={(e) =>
                                    handleUpdateSkill(item.id, { name: e.target.value })
                                  }
                                  placeholder="Nama mata pelajaran"
                                  className="w-full px-2 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                                />
                              </td>
                              <td className="py-1.5 px-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={typeof item.score === 'number' ? item.score : ''}
                                  onChange={(e) => {
                                    const raw = e.target.value.trim();
                                    if (!raw) {
                                      handleUpdateSkill(item.id, { score: undefined, predicate: '' });
                                      return;
                                    }
                                    const num = Math.max(0, Math.min(100, Math.round(Number(raw))));
                                    handleUpdateSkill(item.id, { score: num });
                                  }}
                                  placeholder="0-100"
                                  className="w-full px-2 py-1.5 text-center font-mono-num border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                                />
                              </td>
                              <td className="py-1.5 px-1.5">
                                <select
                                  value={item.predicate ?? ''}
                                  onChange={(e) =>
                                    handleUpdateSkill(item.id, { predicate: e.target.value })
                                  }
                                  className="w-full px-1.5 py-1.5 text-center font-semibold border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-700"
                                >
                                  {K13_PREDICATE_OPTIONS.map((p) => (
                                    <option key={p || 'empty'} value={p}>
                                      {p || '-'}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-1.5 px-1.5">
                                <textarea
                                  rows={2}
                                  value={item.description}
                                  onChange={(e) =>
                                    handleUpdateSkill(item.id, { description: e.target.value })
                                  }
                                  placeholder="Memiliki penguasaan keterampilan..."
                                  className="w-full px-2 py-1 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                                />
                              </td>
                              <td className="py-2 px-1 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSkill(item.id)}
                                  className="p-1 text-slate-400 hover:text-red-600 rounded"
                                  aria-label={`Hapus ${item.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. D. EKSTRAKURIKULER & E. PRESTASI */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            {/* D. Ekstrakurikuler */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">D. Ekstrakurikuler</h2>
                <button
                  type="button"
                  onClick={() =>
                    setMeta((p) => ({
                      ...p,
                      ekskul: [...p.ekskul, { name: '', predicate: '', description: '' }],
                    }))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Baris
                </button>
              </div>
              <div className="space-y-2.5">
                {meta.ekskul.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[24px_1fr_110px_28px] sm:grid-cols-[24px_1fr_110px_1.2fr_28px] gap-2 items-center text-xs"
                  >
                    <span className="text-center font-mono-num text-slate-500">{idx + 1}.</span>
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) =>
                        setMeta((p) => ({
                          ...p,
                          ekskul: p.ekskul.map((it, i) =>
                            i === idx ? { ...it, name: e.target.value } : it
                          ),
                        }))
                      }
                      placeholder="Nama kegiatan"
                      className="px-2.5 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                    />
                    <select
                      value={row.predicate}
                      onChange={(e) =>
                        setMeta((p) => ({
                          ...p,
                          ekskul: p.ekskul.map((it, i) =>
                            i === idx ? { ...it, predicate: e.target.value } : it
                          ),
                        }))
                      }
                      className="px-2 py-1.5 border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-700"
                    >
                      {K13_EKSKUL_PREDICATE_OPTIONS.map((opt) => (
                        <option key={opt || 'empty'} value={opt}>
                          {opt || 'Predikat'}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={row.description}
                      onChange={(e) =>
                        setMeta((p) => ({
                          ...p,
                          ekskul: p.ekskul.map((it, i) =>
                            i === idx ? { ...it, description: e.target.value } : it
                          ),
                        }))
                      }
                      placeholder="Keterangan"
                      className="px-2.5 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-700 col-span-3 sm:col-span-1"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setMeta((p) => ({
                          ...p,
                          ekskul:
                            p.ekskul.length > 2
                              ? p.ekskul.filter((_, i) => i !== idx)
                              : p.ekskul.map((it, i) =>
                                  i === idx ? { name: '', predicate: '', description: '' } : it
                                ),
                        }))
                      }
                      className="p-1 text-slate-400 hover:text-red-600 rounded justify-self-center"
                      aria-label="Hapus baris ekstrakurikuler"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* E. Prestasi */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">E. Prestasi</h2>
                <button
                  type="button"
                  onClick={() =>
                    setMeta((p) => ({
                      ...p,
                      prestasi: [...p.prestasi, { jenis: '', description: '' }],
                    }))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Baris
                </button>
              </div>
              <div className="space-y-2.5">
                {meta.prestasi.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-[24px_1fr_1.3fr_28px] gap-2 items-center text-xs">
                    <span className="text-center font-mono-num text-slate-500">{idx + 1}.</span>
                    <input
                      type="text"
                      value={row.jenis}
                      onChange={(e) =>
                        setMeta((p) => ({
                          ...p,
                          prestasi: p.prestasi.map((it, i) =>
                            i === idx ? { ...it, jenis: e.target.value } : it
                          ),
                        }))
                      }
                      placeholder="Jenis prestasi"
                      className="px-2.5 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                    />
                    <input
                      type="text"
                      value={row.description}
                      onChange={(e) =>
                        setMeta((p) => ({
                          ...p,
                          prestasi: p.prestasi.map((it, i) =>
                            i === idx ? { ...it, description: e.target.value } : it
                          ),
                        }))
                      }
                      placeholder="Keterangan prestasi"
                      className="px-2.5 py-1.5 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setMeta((p) => ({
                          ...p,
                          prestasi:
                            p.prestasi.length > 2
                              ? p.prestasi.filter((_, i) => i !== idx)
                              : p.prestasi.map((it, i) =>
                                  i === idx ? { jenis: '', description: '' } : it
                                ),
                        }))
                      }
                      className="p-1 text-slate-400 hover:text-red-600 rounded justify-self-center"
                      aria-label="Hapus baris prestasi"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 4. F. KETIDAKHADIRAN, G. CATATAN WALI KELAS, H. TANGGAPAN ORANG TUA/WALI */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-900">F. Ketidakhadiran</h2>
                <div className="space-y-2 text-xs">
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-700">Sakit (hari)</span>
                    <input
                      type="number"
                      min={0}
                      value={meta.sakit}
                      onChange={(e) =>
                        setMeta((p) => ({ ...p, sakit: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))
                      }
                      className="w-24 px-2.5 py-1.5 border border-slate-200 rounded font-mono-num text-right focus:outline-none focus:border-blue-700"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-700">Izin (hari)</span>
                    <input
                      type="number"
                      min={0}
                      value={meta.izin}
                      onChange={(e) =>
                        setMeta((p) => ({ ...p, izin: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))
                      }
                      className="w-24 px-2.5 py-1.5 border border-slate-200 rounded font-mono-num text-right focus:outline-none focus:border-blue-700"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-700">Tanpa Keterangan (hari)</span>
                    <input
                      type="number"
                      min={0}
                      value={meta.tanpaKeterangan}
                      onChange={(e) =>
                        setMeta((p) => ({
                          ...p,
                          tanpaKeterangan: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-24 px-2.5 py-1.5 border border-slate-200 rounded font-mono-num text-right focus:outline-none focus:border-blue-700"
                    />
                  </label>
                </div>
              </div>

              <label className="space-y-1.5 block text-xs">
                <span className="text-sm font-semibold text-slate-900 block">
                  G. Catatan Wali Kelas
                </span>
                <textarea
                  rows={4}
                  value={meta.catatanWali}
                  onChange={(e) => setMeta((p) => ({ ...p, catatanWali: e.target.value }))}
                  placeholder="Tulis catatan wali kelas..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
              </label>

              <label className="space-y-1.5 block text-xs">
                <span className="text-sm font-semibold text-slate-900 block">
                  H. Tanggapan Orang Tua/Wali
                </span>
                <textarea
                  rows={4}
                  value={meta.tanggapanOrangTua}
                  onChange={(e) => setMeta((p) => ({ ...p, tanggapanOrangTua: e.target.value }))}
                  placeholder="Kosongkan jika diisi tulisan tangan saat rapor dicetak..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
              </label>
            </div>

            {isK13SemesterDua(studentDraft.semester || school.semester) && (
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    Keterangan Kenaikan Kelas (Khusus Semester 2)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {K13_KENAIKAN_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMeta((p) => ({ ...p, kenaikanKelas: preset }))}
                        className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                          (meta.kenaikanKelas ?? '').trim().toUpperCase() === preset
                            ? 'bg-blue-800 text-white border-blue-800'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  value={
                    meta.kenaikanKelas ??
                    getDefaultK13KenaikanKelas(studentDraft.kelas || school.kelas)
                  }
                  onChange={(e) => setMeta((p) => ({ ...p, kenaikanKelas: e.target.value }))}
                  placeholder="NAIK KE KELAS XI ( SEBELAS )"
                  className="w-full px-3 py-2 text-xs font-semibold uppercase border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* PREVIEW / PRINT DESK */}
      <div
        ref={printContainerRef}
        className={`${
          viewMode === 'preview' ? 'block' : 'hidden print:block'
        } print-only-container print-preview-desk bg-slate-200/75 p-4 sm:p-8 rounded-lg overflow-x-auto print:overflow-visible print:bg-transparent print:p-0`}
      >
        <PrintableK13ReportSheet
          student={previewStudent}
          school={effectiveSchool}
          meta={meta}
          paperSize={paperSize}
          fontSize={fontSize}
          startPageNumber={startPageNumber}
          showQrSignatures={showQrSignatures}
          showParentSignLine={showParentSignLine}
          showWaliName={showWaliName}
        />
      </div>
    </div>
  );
}
