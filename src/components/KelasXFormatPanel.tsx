import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Eye,
  ListChecks,
  Pencil,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  DEFAULT_REPORT_FONT_SIZE,
  getIpaComponentSubjects,
  getIpsComponentSubjects,
  isIpaCombinedSubject,
  isIpaComponentSubject,
  isIpsCombinedSubject,
  isIpsComponentSubject,
  REPORT_FONT_SIZE_OPTIONS,
} from '../constants/defaultData';
import { SchoolConfig, Student, Subject, WaliKelasAccount } from '../types/sas';
import { resolveWaliAccountForClass } from '../utils/semesterFilter';
import {
  calculateSubjectAverage,
  formatFinalScore,
  getFinalSubjectScore,
  isAutoCompetencyNote,
  resolveCompetencyNote,
  suggestCompetencyNote,
  suggestWaliKelasNote,
} from '../utils/calculations';
import {
  getDefaultKenaikanKelas,
  isSemesterSatu,
  KENAIKAN_KELAS_PRESETS,
  loadKelasXReportMeta,
  PREDIKAT_EKSKUL_OPTIONS,
  saveKelasXReportMeta,
} from '../utils/kelasXReportMeta';
import { printReportDirectly } from '../utils/directPrint';
import { loadKotaTanggalOverride, saveKotaTanggalOverride } from '../utils/kotaTanggal';
import { KotaTanggalEditor } from './KotaTanggalEditor';
import { PrintableKelasXReportSheet } from './PrintableKelasXReportSheet';

interface KelasXFormatPanelProps {
  students: Student[];
  subjects: Subject[];
  school: SchoolConfig;
  selectedClass: string;
  availableClasses: string[];
  waliKelasAccounts: WaliKelasAccount[];
  selectedExistingId: string;
  onSelectClass: (cls: string) => void;
  onSelectExistingId: (id: string) => void;
  onCreateStudentReport: (studentData: Omit<Student, 'id'>) => Promise<Student>;
  onSaveExistingStudent: (updated: Student) => Promise<void>;
  onUpdateKotaTanggal?: (nextKotaTanggal: string) => void;
  onStatus: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}

function makeBlankKelasXStudent(
  school: SchoolConfig,
  subjects: Subject[],
  fallbackClass: string
): Student {
  return {
    id: '__new_kelas_x__',
    name: '',
    nis: '',
    nisn: '',
    kelas: fallbackClass || school.kelas || 'X-1',
    namaSekolah: school.namaSekolah || '',
    alamatSekolah: school.alamatSekolah || '',
    fase: 'E',
    semester: school.semester || '2',
    tahunPelajaran: school.tahunPelajaran || '2024/2025',
    enrolledSubjectIds: subjects.map((s) => s.id),
    scores: {},
    finalScores: {},
    competencyNotes: {},
    attendance: { sakit: 0, izin: 0, tanpaKeterangan: 0 },
    catatan: '',
    kokurikuler: '',
    ekstrakurikuler: [],
  };
}

const DEFAULT_KOKURIKULER_SAMPLE =
  'Pada semester ini, ananda menunjukkan capaian yang sangat baik dalam penguatan profil lulusan, yang ditunjukkan melalui kegiatan kokurikuler sekolah.\n' +
  'Pada dimensi kewargaan, ananda mahir dalam subdimensi kewargaan lokal.\n' +
  'Pada dimensi kreativitas, ananda mahir dalam subdimensi karya.\n' +
  'Pada dimensi komunikasi, ananda mahir dalam subdimensi membaca, menulis.';

export function KelasXFormatPanel({
  students,
  subjects,
  school,
  selectedClass,
  availableClasses,
  waliKelasAccounts,
  selectedExistingId,
  onSelectClass,
  onSelectExistingId,
  onCreateStudentReport,
  onSaveExistingStudent,
  onUpdateKotaTanggal,
  onStatus,
  onError,
}: KelasXFormatPanelProps) {
  const [localKotaTanggal, setLocalKotaTanggal] = useState<string | null>(() =>
    onUpdateKotaTanggal ? null : loadKotaTanggalOverride()
  );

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
    return students.filter(
      (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls
    );
  }, [students, selectedClass, school.kelas]);

  const fallbackClass =
    selectedClass !== 'ALL' ? selectedClass : availableClasses[0] || school.kelas || 'X-1';

  const [isNewStudent, setIsNewStudent] = useState(students.length === 0);
  const [viewMode, setViewMode] = useState<'both' | 'preview'>('both');
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [fontSize, setFontSize] = useState<number>(DEFAULT_REPORT_FONT_SIZE);
  const [showQrSignatures, setShowQrSignatures] = useState(false);
  const [startPageNo, setStartPageNo] = useState(1);
  const [saving, setSaving] = useState(false);
  const [printBlockedHint, setPrintBlockedHint] = useState(false);
  const [showSubjectSelector, setShowSubjectSelector] = useState(true);
  const printContainerRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState<Student>(() => {
    const initial =
      students.find((s) => s.id === selectedExistingId) ?? classStudents[0] ?? students[0];
    if (!initial) return makeBlankKelasXStudent(school, subjects, fallbackClass);
    return {
      ...initial,
      enrolledSubjectIds:
        initial.enrolledSubjectIds && initial.enrolledSubjectIds.length > 0
          ? initial.enrolledSubjectIds
          : subjects.map((s) => s.id),
      finalScores: { ...(initial.finalScores ?? {}) },
      competencyNotes: { ...(initial.competencyNotes ?? {}) },
      ekstrakurikuler: [...(initial.ekstrakurikuler ?? [])],
    };
  });

  const [kenaikanKelas, setKenaikanKelas] = useState<string>(() => {
    const initial =
      students.find((s) => s.id === selectedExistingId) ?? classStudents[0] ?? students[0];
    return loadKelasXReportMeta(initial?.id, initial?.kelas || fallbackClass).kenaikanKelas ?? '';
  });

  const [ekskulPredicates, setEkskulPredicates] = useState<string[]>(() => {
    const initial =
      students.find((s) => s.id === selectedExistingId) ?? classStudents[0] ?? students[0];
    return loadKelasXReportMeta(initial?.id, initial?.kelas || fallbackClass).ekskulPredicates ?? [];
  });

  useEffect(() => {
    if (isNewStudent) return;
    const pool = classStudents.length > 0 ? classStudents : students;
    const target = pool.find((s) => s.id === selectedExistingId) ?? pool[0];
    if (!target) {
      setIsNewStudent(true);
      setDraft(makeBlankKelasXStudent(school, subjects, fallbackClass));
      setKenaikanKelas(getDefaultKenaikanKelas(fallbackClass));
      setEkskulPredicates([]);
      return;
    }
    if (target.id !== selectedExistingId) {
      onSelectExistingId(target.id);
    }
    setDraft({
      ...target,
      enrolledSubjectIds:
        target.enrolledSubjectIds && target.enrolledSubjectIds.length > 0
          ? target.enrolledSubjectIds
          : subjects.map((s) => s.id),
      finalScores: { ...(target.finalScores ?? {}) },
      competencyNotes: { ...(target.competencyNotes ?? {}) },
      ekstrakurikuler: [...(target.ekstrakurikuler ?? [])],
    });
    const meta = loadKelasXReportMeta(target.id, target.kelas || school.kelas);
    setKenaikanKelas(meta.kenaikanKelas ?? getDefaultKenaikanKelas(target.kelas));
    setEkskulPredicates(meta.ekskulPredicates ?? []);
  }, [isNewStudent, selectedExistingId, classStudents, students]);

  const effectiveSchool = useMemo(() => {
    const cls = (draft.kelas || school.kelas || '').trim();
    const matchedWali = resolveWaliAccountForClass(
      waliKelasAccounts,
      cls,
      draft.tahunPelajaran || school.tahunPelajaran
    );
    const kotaTanggal = localKotaTanggal ?? school.kotaTanggal;
    return matchedWali
      ? {
          ...school,
          kotaTanggal,
          waliKelasNama: matchedWali.fullName || school.waliKelasNama,
          waliKelasNip: matchedWali.nip || school.waliKelasNip,
        }
      : { ...school, kotaTanggal };
  }, [school, draft.kelas, draft.tahunPelajaran, waliKelasAccounts, localKotaTanggal]);

  const enrolledSet = useMemo(() => {
    if (!draft.enrolledSubjectIds || draft.enrolledSubjectIds.length === 0) {
      return new Set(subjects.map((s) => s.id));
    }
    return new Set(draft.enrolledSubjectIds);
  }, [draft.enrolledSubjectIds, subjects]);

  const activeSubjects = useMemo(
    () => subjects.filter((s) => enrolledSet.has(s.id)),
    [subjects, enrolledSet]
  );

  const ipaSubject = useMemo(() => subjects.find(isIpaCombinedSubject) ?? null, [subjects]);
  const ipaComponents = useMemo(() => getIpaComponentSubjects(subjects), [subjects]);
  const ipsSubject = useMemo(() => subjects.find(isIpsCombinedSubject) ?? null, [subjects]);
  const ipsComponents = useMemo(() => getIpsComponentSubjects(subjects), [subjects]);

  const ipaBreakdown = useMemo(() => {
    const items: { id: string; name: string; score: number }[] = [];
    for (const comp of ipaComponents) {
      const val = getFinalSubjectScore(draft, comp.id);
      if (val !== null) {
        items.push({ id: comp.id, name: comp.name, score: val });
      }
    }
    const average =
      items.length > 0
        ? Math.round(items.reduce((sum, item) => sum + item.score, 0) / items.length)
        : null;
    return { items, average };
  }, [ipaComponents, draft]);

  const ipsBreakdown = useMemo(() => {
    const items: { id: string; name: string; score: number }[] = [];
    for (const comp of ipsComponents) {
      const val = getFinalSubjectScore(draft, comp.id);
      if (val !== null) {
        items.push({ id: comp.id, name: comp.name, score: val });
      }
    }
    const average =
      items.length > 0
        ? Math.round(items.reduce((sum, item) => sum + item.score, 0) / items.length)
        : null;
    return { items, average };
  }, [ipsComponents, draft]);

  function applyComputedCombinedScore(
    prev: Student,
    targetSubj: Subject,
    components: Subject[],
    forceOverwrite: boolean
  ): Student {
    const items: number[] = [];
    for (const comp of components) {
      const val = getFinalSubjectScore(prev, comp.id);
      if (val !== null) items.push(val);
    }
    if (items.length === 0) return prev;
    const existing = prev.finalScores?.[targetSubj.id];
    if (!forceOverwrite && typeof existing === 'number' && Number.isFinite(existing)) {
      return prev;
    }
    const avg = Math.round(items.reduce((a, b) => a + b, 0) / items.length);
    const nextFinalScores = { ...(prev.finalScores ?? {}), [targetSubj.id]: avg };
    const nextNotes = { ...(prev.competencyNotes ?? {}) };
    if (
      forceOverwrite ||
      isAutoCompetencyNote(targetSubj.name, nextNotes[targetSubj.id], school.kkmDefault)
    ) {
      nextNotes[targetSubj.id] = suggestCompetencyNote(
        targetSubj.name,
        avg,
        school.kkmDefault,
        false
      );
    }
    return {
      ...prev,
      finalScores: nextFinalScores,
      competencyNotes: nextNotes,
    };
  }

  function applyComputedIpaScore(prev: Student, targetSubj: Subject, forceOverwrite: boolean): Student {
    return applyComputedCombinedScore(prev, targetSubj, ipaComponents, forceOverwrite);
  }

  function applyComputedIpsScore(prev: Student, targetSubj: Subject, forceOverwrite: boolean): Student {
    return applyComputedCombinedScore(prev, targetSubj, ipsComponents, forceOverwrite);
  }

  function handleToggleSubjectEnrolled(subjectId: string) {
    const toggledSubj = subjects.find((s) => s.id === subjectId);
    setDraft((prev) => {
      const currentSet = new Set(
        prev.enrolledSubjectIds && prev.enrolledSubjectIds.length > 0
          ? prev.enrolledSubjectIds
          : subjects.map((s) => s.id)
      );
      const isChecking = !currentSet.has(subjectId);
      if (!isChecking) {
        if (currentSet.size <= 1) return prev;
        currentSet.delete(subjectId);
      } else {
        currentSet.add(subjectId);
      }
      let nextDraft: Student = {
        ...prev,
        enrolledSubjectIds: subjects.filter((s) => currentSet.has(s.id)).map((s) => s.id),
      };
      if (isChecking && toggledSubj && isIpaCombinedSubject(toggledSubj)) {
        nextDraft = applyComputedIpaScore(nextDraft, toggledSubj, false);
      } else if (isChecking && toggledSubj && isIpsCombinedSubject(toggledSubj)) {
        nextDraft = applyComputedIpsScore(nextDraft, toggledSubj, false);
      }
      return nextDraft;
    });
  }

  function handleMergeSciencesIntoIpa() {
    if (!ipaSubject) return;
    setDraft((prev) => {
      const currentSet = new Set(
        prev.enrolledSubjectIds && prev.enrolledSubjectIds.length > 0
          ? prev.enrolledSubjectIds
          : subjects.map((s) => s.id)
      );
      for (const comp of ipaComponents) {
        currentSet.delete(comp.id);
      }
      currentSet.add(ipaSubject.id);
      const updated: Student = {
        ...prev,
        enrolledSubjectIds: subjects.filter((s) => currentSet.has(s.id)).map((s) => s.id),
      };
      return applyComputedIpaScore(updated, ipaSubject, true);
    });
    const avgMsg =
      ipaBreakdown.average !== null
        ? ` Rata-rata gabungan: ${ipaBreakdown.average} (${ipaBreakdown.items
            .map((it) => `${it.name} ${formatFinalScore(it.score)}`)
            .join(', ')}).`
        : ' Nilai Fisika, Kimia, atau Biologi belum terisi sehingga nilai IPA dapat diisi manual.';
    onStatus(
      `Mapel Fisika, Kimia, dan Biologi digabungkan menjadi ${ipaSubject.name}.${avgMsg}`
    );
  }

  function handleMergeSocialsIntoIps() {
    if (!ipsSubject) return;
    setDraft((prev) => {
      const currentSet = new Set(
        prev.enrolledSubjectIds && prev.enrolledSubjectIds.length > 0
          ? prev.enrolledSubjectIds
          : subjects.map((s) => s.id)
      );
      for (const comp of ipsComponents) {
        currentSet.delete(comp.id);
      }
      currentSet.add(ipsSubject.id);
      const updated: Student = {
        ...prev,
        enrolledSubjectIds: subjects.filter((s) => currentSet.has(s.id)).map((s) => s.id),
      };
      return applyComputedIpsScore(updated, ipsSubject, true);
    });
    const avgMsg =
      ipsBreakdown.average !== null
        ? ` Rata-rata gabungan: ${ipsBreakdown.average} (${ipsBreakdown.items
            .map((it) => `${it.name} ${formatFinalScore(it.score)}`)
            .join(', ')}).`
        : ' Nilai komponen IPS belum terisi sehingga nilai IPS dapat diisi manual.';
    onStatus(
      `Mapel Sejarah, Ekonomi, Sosiologi, dan Geografi digabungkan menjadi ${ipsSubject.name}.${avgMsg}`
    );
  }

  const avgScore = useMemo(() => {
    const vals: number[] = [];
    for (const s of activeSubjects) {
      const v = getFinalSubjectScore(draft, s.id);
      if (v !== null) vals.push(v);
    }
    if (vals.length === 0) return calculateSubjectAverage([]);
    return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
  }, [activeSubjects, draft]);

  function handleScoreChange(subject: Subject, raw: string) {
    const normalized = raw.replace(',', '.').trim();
    setDraft((prev) => {
      const nextFinalScores = { ...(prev.finalScores ?? {}) };
      if (normalized === '') {
        delete nextFinalScores[subject.id];
      } else {
        const parsed = Number(normalized);
        if (Number.isNaN(parsed)) return prev;
        nextFinalScores[subject.id] = Number(Math.max(0, Math.min(100, parsed)).toFixed(2));
      }
      const nextDraft: Student = { ...prev, finalScores: nextFinalScores };
      const currentNote = prev.competencyNotes?.[subject.id];
      if (isAutoCompetencyNote(subject.name, currentNote, school.kkmDefault)) {
        const nextVal = getFinalSubjectScore(nextDraft, subject.id);
        const nextNotes = { ...(prev.competencyNotes ?? {}) };
        if (nextVal !== null) {
          nextNotes[subject.id] = suggestCompetencyNote(
            subject.name,
            nextVal,
            school.kkmDefault,
            false
          );
        } else {
          delete nextNotes[subject.id];
        }
        nextDraft.competencyNotes = nextNotes;
      }
      return nextDraft;
    });
  }

  function handleAutoFillNotes() {
    setDraft((prev) => {
      const nextNotes = { ...(prev.competencyNotes ?? {}) };
      for (const subj of activeSubjects) {
        const val = getFinalSubjectScore(prev, subj.id);
        if (val !== null) {
          nextNotes[subj.id] = suggestCompetencyNote(
            subj.name,
            val,
            school.kkmDefault,
            true
          );
        }
      }
      const totalAbs =
        prev.attendance.sakit + prev.attendance.izin + prev.attendance.tanpaKeterangan;
      return {
        ...prev,
        competencyNotes: nextNotes,
        kokurikuler: prev.kokurikuler?.trim() ? prev.kokurikuler : DEFAULT_KOKURIKULER_SAMPLE,
        catatan: prev.catatan.trim() || suggestWaliKelasNote(avgScore, totalAbs),
      };
    });
    onStatus('Capaian Kompetensi dan Catatan Wali Kelas otomatis dilengkapi.');
  }

  async function handleSave() {
    if (!draft.name.trim()) {
      onError('Nama siswa wajib diisi sebelum menyimpan.');
      return;
    }
    setSaving(true);
    onError(null);
    onStatus(null);
    try {
      const nextNotes = { ...(draft.competencyNotes ?? {}) };
      for (const subj of activeSubjects) {
        const val = getFinalSubjectScore(draft, subj.id);
        const resolved = resolveCompetencyNote(
          subj.name,
          nextNotes[subj.id],
          val,
          school.kkmDefault
        );
        if (resolved) nextNotes[subj.id] = resolved;
      }

      const rawEkskul = draft.ekstrakurikuler ?? [];
      const keptIndices: number[] = [];
      const cleanedEkskul = rawEkskul.filter((row, idx) => {
        const keep = Boolean(row.name.trim() || row.description.trim() || (ekskulPredicates[idx] ?? '').trim());
        if (keep) keptIndices.push(idx);
        return keep;
      });
      const cleanedPredicates = keptIndices.map((idx) => ekskulPredicates[idx] ?? '');

      const payload: Student = {
        ...draft,
        name: draft.name.trim().toUpperCase(),
        nis: draft.nis.trim() || '-',
        nisn: draft.nisn.trim(),
        kelas: draft.kelas.trim() || fallbackClass,
        competencyNotes: nextNotes,
        ekstrakurikuler: cleanedEkskul,
      };

      if (isNewStudent) {
        const { id: _ignored, ...createPayload } = payload;
        const created = await onCreateStudentReport(createPayload);
        saveKelasXReportMeta(created.id, {
          kenaikanKelas,
          ekskulPredicates: cleanedPredicates,
        });
        setIsNewStudent(false);
        onSelectExistingId(created.id);
        setDraft(created);
        setEkskulPredicates(cleanedPredicates);
        onStatus(
          `Rapor Format Kelas X untuk ${created.name} (${created.kelas}) berhasil disimpan.`
        );
      } else {
        await onSaveExistingStudent(payload);
        saveKelasXReportMeta(payload.id, {
          kenaikanKelas,
          ekskulPredicates: cleanedPredicates,
        });
        setDraft(payload);
        setEkskulPredicates(cleanedPredicates);
        onStatus(
          `Perubahan Format Kelas X untuk ${payload.name} (${payload.kelas}) berhasil disimpan.`
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan data rapor Kelas X.');
    } finally {
      setSaving(false);
    }
  }

  function handlePrint() {
    setPrintBlockedHint(false);
    const safeName = (draft.name || 'Siswa').trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
    const safeClass = (draft.kelas || 'Kelas').trim().replace(/[^a-zA-Z0-9_-]+/g, '_');

    printReportDirectly({
      title: `Rapor_KelasX_${safeName}_${safeClass}`,
      container: printContainerRef.current,
      paperSize,
      onStarted: () => setPrintBlockedHint(false),
      onBlocked: () => setPrintBlockedHint(true),
    });
  }

  const ekskulRows = draft.ekstrakurikuler ?? [];

  return (
    <div className="space-y-5 print:space-y-0">
      <style media="print">{`
        @page {
          size: ${paperSize === 'F4' ? '215mm 330mm' : '210mm 297mm'};
          margin: 0;
        }
        .report-sheet {
          width: ${paperSize === 'F4' ? '215mm' : '210mm'} !important;
          min-height: ${paperSize === 'F4' ? '330mm' : '297mm'} !important;
        }
      `}</style>

      {/* Toolbar (Hidden in print) */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedClass}
              onChange={(e) => onSelectClass(e.target.value)}
              aria-label="Filter Kelas Format Kelas X"
              className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            >
              <option value="ALL">Semua Kelas ({students.length})</option>
              {availableClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>

            {!isNewStudent && (classStudents.length > 0 || students.length > 0) && (
              <select
                value={draft.id}
                onChange={(e) => {
                  setIsNewStudent(false);
                  onSelectExistingId(e.target.value);
                }}
                aria-label="Pilih Siswa"
                className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[220px]"
              >
                {(classStudents.length > 0 ? classStudents : students).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.kelas} · {s.nis})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => {
                if (isNewStudent && students.length > 0) {
                  setIsNewStudent(false);
                } else {
                  setIsNewStudent(true);
                  setDraft(makeBlankKelasXStudent(school, subjects, fallbackClass));
                  setKenaikanKelas(getDefaultKenaikanKelas(fallbackClass));
                  setEkskulPredicates([]);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {isNewStudent ? 'Pilih Siswa Ada' : 'Siswa Baru'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setViewMode('both')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                  viewMode === 'both'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Pencil className="w-3 h-3" />
                Edit &amp; Pratinjau
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                  viewMode === 'preview'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3 h-3" />
                Pratinjau Penuh
              </button>
            </div>

            <button
              type="button"
              onClick={handleAutoFillNotes}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-700" />
              Lengkapi Deskripsi
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Data'}
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak 2 Halaman
            </button>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-700">
          <div className="inline-flex items-center gap-1.5">
            <span className="text-slate-500">Kertas:</span>
            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as 'A4' | 'F4')}
              className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
            >
              <option value="A4">A4 (210 × 297 mm)</option>
              <option value="F4">F4 / Folio (215 × 330 mm)</option>
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <span className="text-slate-500">Huruf:</span>
            <select
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
            >
              {REPORT_FONT_SIZE_OPTIONS.map((sz) => (
                <option key={sz} value={sz}>
                  {sz} pt{sz === DEFAULT_REPORT_FONT_SIZE ? ' (Standar)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <span className="text-slate-500">Mulai Hal:</span>
            <input
              type="number"
              min={1}
              max={20}
              value={startPageNo}
              onChange={(e) =>
                setStartPageNo(Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1))))
              }
              className="w-16 px-2 py-1 text-xs font-mono-num border border-slate-200 rounded bg-white"
            />
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showQrSignatures}
              onChange={(e) => setShowQrSignatures(e.target.checked)}
              className="accent-blue-800 rounded"
            />
            QR Code tanda tangan
          </label>
        </div>

        {printBlockedHint && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md">
            <span>
              Jendela pratinjau membatasi dialog cetak langsung. Klik{' '}
              <strong>Buka di Tab Baru</strong> untuk langsung mencetak tanpa menyimpan PDF, atau
              tekan <strong>Ctrl + P / Cmd + P</strong>.
            </span>
            <a
              href={typeof window !== 'undefined' ? window.location.href : '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Buka di Tab Baru
            </a>
          </div>
        )}
      </div>

      {/* Inline Editor Matching Uploaded Scans x-1 & x-2 (Hidden in print) */}
      {viewMode === 'both' && (
        <div className="no-print space-y-5">
          {/* Page 1 Editor */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Halaman 1 — LAPORAN HASIL BELAJAR (Kelompok Mata Pelajaran Umum)
                </h2>
                <p className="text-xs text-slate-500">
                  Format 2 halaman sesuai contoh: Identitas 2 kolom, tabel No · Mata Pelajaran · Nilai
                  Akhir · Capaian Kompetensi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSubjectSelector((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-900 bg-white border border-blue-200 rounded-md hover:bg-blue-50 whitespace-nowrap shrink-0"
              >
                <ListChecks className="w-3.5 h-3.5" />
                {showSubjectSelector
                  ? 'Tutup Filter Mapel'
                  : `Pilih Mapel Siswa (${activeSubjects.length}/${subjects.length})`}
              </button>
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 border-b border-slate-200 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Nama</span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value.toUpperCase() }))}
                  placeholder="NAMA SISWA"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md uppercase"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">NIS</span>
                <input
                  type="text"
                  value={draft.nis}
                  onChange={(e) => setDraft((p) => ({ ...p, nis: e.target.value }))}
                  placeholder="13154"
                  className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded-md"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">NISN</span>
                <input
                  type="text"
                  value={draft.nisn}
                  onChange={(e) => setDraft((p) => ({ ...p, nisn: e.target.value }))}
                  placeholder="0097890979"
                  className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded-md"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Kelas</span>
                <input
                  type="text"
                  value={draft.kelas}
                  onChange={(e) => setDraft((p) => ({ ...p, kelas: e.target.value }))}
                  placeholder="X-7"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Fase</span>
                <input
                  type="text"
                  value={draft.fase ?? ''}
                  onChange={(e) => setDraft((p) => ({ ...p, fase: e.target.value }))}
                  placeholder="E"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Semester</span>
                <select
                  value={draft.semester ?? school.semester ?? '2'}
                  onChange={(e) => setDraft((p) => ({ ...p, semester: e.target.value }))}
                  aria-label="Pilih Semester"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="1">1 (Ganjil — tanpa Kenaikan Kelas)</option>
                  <option value="2">2 (Genap — dengan Kenaikan Kelas)</option>
                  {(() => {
                    const current = (draft.semester ?? school.semester ?? '').trim();
                    if (current && current !== '1' && current !== '2') {
                      return <option value={current}>{current}</option>;
                    }
                    return null;
                  })()}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Tahun Pelajaran</span>
                <input
                  type="text"
                  value={draft.tahunPelajaran ?? ''}
                  onChange={(e) => setDraft((p) => ({ ...p, tahunPelajaran: e.target.value }))}
                  placeholder="2024/2025"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Nama Sekolah</span>
                <input
                  type="text"
                  value={draft.namaSekolah ?? ''}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, namaSekolah: e.target.value.toUpperCase() }))
                  }
                  placeholder={school.namaSekolah}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md uppercase"
                />
              </label>
            </div>

            {showSubjectSelector && (
              <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">
                    Centang mata pelajaran yang diikuti siswa pada rapor ini:
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {ipaSubject && ipaComponents.length > 0 && (
                      <button
                        type="button"
                        onClick={handleMergeSciencesIntoIpa}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Gabungkan Fisika, Kimia &amp; Biologi → IPA
                      </button>
                    )}
                    {ipsSubject && ipsComponents.length > 0 && (
                      <button
                        type="button"
                        onClick={handleMergeSocialsIntoIps}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Gabungkan Mapel IPS → IPS
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {subjects.map((subj) => {
                    const isIpa = isIpaCombinedSubject(subj);
                    const isIps = isIpsCombinedSubject(subj);
                    const isIpaComp = isIpaComponentSubject(subj);
                    const isIpsComp = isIpsComponentSubject(subj);
                    return (
                      <label
                        key={subj.id}
                        className={`flex items-center gap-2 px-2.5 py-1.5 text-xs border rounded cursor-pointer transition-colors ${
                          isIpa
                            ? 'bg-blue-50/60 border-blue-200 hover:border-blue-400'
                            : isIps
                              ? 'bg-emerald-50/60 border-emerald-200 hover:border-emerald-400'
                              : 'bg-white border-slate-200 hover:border-blue-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={enrolledSet.has(subj.id)}
                          onChange={() => handleToggleSubjectEnrolled(subj.id)}
                          className="accent-blue-800 shrink-0"
                        />
                        <span className="truncate text-slate-800">
                          {subj.name}
                          {isIpa && (
                            <span className="text-[11px] text-blue-800">
                              {' '}
                              · Fisika, Kimia, Biologi
                            </span>
                          )}
                          {isIps && (
                            <span className="text-[11px] text-emerald-800">
                              {' '}
                              · Sejarah, Ekonomi, Sosiologi, Geografi
                            </span>
                          )}
                          {isIpaComp && (
                            <span className="text-[11px] text-slate-500"> (Bagian IPA)</span>
                          )}
                          {isIpsComp && (
                            <span className="text-[11px] text-slate-500"> (Bagian IPS)</span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                    <th className="py-2.5 px-3 w-12 text-center border-r border-slate-200">No</th>
                    <th className="py-2.5 px-3 w-[230px] border-r border-slate-200">
                      Mata Pelajaran
                    </th>
                    <th className="py-2.5 px-3 w-[95px] text-center border-r border-slate-200">
                      Nilai Akhir
                    </th>
                    <th className="py-2.5 px-3">Capaian Kompetensi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeSubjects.map((subj, idx) => {
                    const isIpa = isIpaCombinedSubject(subj);
                    const isIps = isIpsCombinedSubject(subj);
                    const scoreVal = getFinalSubjectScore(draft, subj.id);
                    const noteVal = draft.competencyNotes?.[subj.id] ?? '';
                    return (
                      <tr key={subj.id}>
                        <td className="py-2 px-3 text-center font-mono-num text-slate-600 border-r border-slate-200">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-900 border-r border-slate-200">
                          <div>{subj.name}</div>
                          {isIpa && ipaBreakdown.average !== null && (
                            <div className="mt-1 text-[11px] font-normal">
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((prev) => applyComputedIpaScore(prev, subj, true))
                                }
                                className="text-blue-800 hover:underline font-medium"
                              >
                                Hitung rata-rata ({ipaBreakdown.average})
                              </button>
                            </div>
                          )}
                          {isIps && ipsBreakdown.average !== null && (
                            <div className="mt-1 text-[11px] font-normal">
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((prev) => applyComputedIpsScore(prev, subj, true))
                                }
                                className="text-emerald-800 hover:underline font-medium"
                              >
                                Hitung rata-rata ({ipsBreakdown.average})
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 border-r border-slate-200">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={scoreVal !== null ? formatFinalScore(scoreVal) : ''}
                            onChange={(e) => handleScoreChange(subj, e.target.value)}
                            placeholder="-"
                            className="w-full px-2 py-1.5 text-center text-xs font-mono-num font-semibold border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <textarea
                            rows={2}
                            value={noteVal}
                            onChange={(e) => {
                              const next = e.target.value;
                              setDraft((prev) => {
                                const notes = { ...(prev.competencyNotes ?? {}) };
                                if (next) notes[subj.id] = next;
                                else delete notes[subj.id];
                                return { ...prev, competencyNotes: notes };
                              });
                            }}
                            placeholder="Otomatis terisi dari nilai akhir atau ketik manual..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Page 2 Editor */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Halaman 2 — Kokurikuler, Ekstrakurikuler, Ketidakhadiran, Catatan &amp; Kenaikan
                  Kelas
                </h2>
                <p className="text-xs text-slate-500">
                  Menampilkan kotak Kokurikuler, kolom Predikat pada Ekstrakurikuler, dan kotak
                  Keterangan Kenaikan Kelas.
                </p>
              </div>
              <button
                type="button"
                disabled={ekskulRows.length >= 10}
                onClick={() => {
                  setDraft((prev) => ({
                    ...prev,
                    ekstrakurikuler: [...(prev.ekstrakurikuler ?? []), { name: '', description: '' }],
                  }));
                  setEkskulPredicates((prev) => [...prev, '']);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-white border border-blue-200 rounded-md hover:bg-blue-50 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Ekstrakurikuler
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 space-y-2 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Kokurikuler</h3>
                  <p className="text-xs text-slate-500">
                    Deskripsi penguatan profil lulusan dan dimensi kokurikuler siswa.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      kokurikuler: DEFAULT_KOKURIKULER_SAMPLE,
                    }))
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Isi Templat Kokurikuler
                </button>
              </div>
              <textarea
                rows={3}
                maxLength={1500}
                value={draft.kokurikuler ?? ''}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, kokurikuler: e.target.value }))
                }
                placeholder="Tuliskan deskripsi kegiatan kokurikuler siswa..."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
              />
              <p className="text-[11px] text-slate-400 text-right">
                {(draft.kokurikuler ?? '').length}/1500 karakter
              </p>
            </div>

            <div className="overflow-x-auto border-b border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                    <th className="py-2.5 px-3 w-12 text-center border-r border-slate-200">No</th>
                    <th className="py-2.5 px-3 w-[220px] border-r border-slate-200">
                      Kegiatan Ekstrakurikuler
                    </th>
                    <th className="py-2.5 px-3 w-[140px] border-r border-slate-200">Predikat</th>
                    <th className="py-2.5 px-3">Keterangan</th>
                    <th className="py-2.5 px-3 w-14 text-center">Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {ekskulRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 px-4 text-center text-slate-500">
                        Belum ada data ekstrakurikuler (saat dicetak tampil 2 baris kosong sesuai
                        format).
                      </td>
                    </tr>
                  ) : (
                    ekskulRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 text-center font-mono-num text-slate-600 border-r border-slate-200">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-2.5 border-r border-slate-200">
                          <input
                            type="text"
                            maxLength={120}
                            value={row.name}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                ekstrakurikuler: (prev.ekstrakurikuler ?? []).map((r, i) =>
                                  i === idx ? { ...r, name: e.target.value } : r
                                ),
                              }))
                            }
                            placeholder="Contoh: Pramuka"
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                          />
                        </td>
                        <td className="py-2 px-2.5 border-r border-slate-200">
                          <select
                            value={ekskulPredicates[idx] ?? ''}
                            onChange={(e) =>
                              setEkskulPredicates((prev) => {
                                const next = [...prev];
                                while (next.length <= idx) next.push('');
                                next[idx] = e.target.value;
                                return next;
                              })
                            }
                            className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                          >
                            {PREDIKAT_EKSKUL_OPTIONS.map((opt) => (
                              <option key={opt || 'empty'} value={opt}>
                                {opt || '- Pilih -'}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2.5">
                          <input
                            type="text"
                            maxLength={300}
                            value={row.description}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                ekstrakurikuler: (prev.ekstrakurikuler ?? []).map((r, i) =>
                                  i === idx ? { ...r, description: e.target.value } : r
                                ),
                              }))
                            }
                            placeholder="Keterangan capaian kegiatan..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                          />
                        </td>
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setDraft((prev) => ({
                                ...prev,
                                ekstrakurikuler: (prev.ekstrakurikuler ?? []).filter(
                                  (_, i) => i !== idx
                                ),
                              }));
                              setEkskulPredicates((prev) => prev.filter((_, i) => i !== idx));
                            }}
                            aria-label="Hapus baris ekstrakurikuler"
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded"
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

            <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="space-y-2.5 text-xs">
                <h3 className="text-sm font-semibold text-slate-900">Ketidakhadiran</h3>
                {(['sakit', 'izin', 'tanpaKeterangan'] as const).map((field) => (
                  <div key={field} className="grid grid-cols-[125px_1fr_auto] items-center gap-2">
                    <label className="font-medium text-slate-700">
                      {field === 'sakit'
                        ? 'Sakit'
                        : field === 'izin'
                          ? 'Izin'
                          : 'Tanpa Keterangan'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={draft.attendance[field]}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          attendance: {
                            ...prev.attendance,
                            [field]: Math.max(
                              0,
                              Math.min(365, Math.floor(Number(e.target.value) || 0))
                            ),
                          },
                        }))
                      }
                      className="px-2.5 py-1.5 text-xs font-mono-num text-right border border-slate-200 rounded"
                    />
                    <span className="text-slate-500">hari</span>
                  </div>
                ))}
              </div>

              <div className="lg:col-span-2 space-y-3 text-xs">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">Catatan Wali Kelas</h3>
                    <button
                      type="button"
                      onClick={() => {
                        const totalAbs =
                          draft.attendance.sakit +
                          draft.attendance.izin +
                          draft.attendance.tanpaKeterangan;
                        setDraft((prev) => ({
                          ...prev,
                          catatan: suggestWaliKelasNote(avgScore, totalAbs),
                        }));
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50"
                    >
                      <Sparkles className="w-3 h-3 text-blue-700" />
                      Buat Saran Catatan
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={draft.catatan}
                    onChange={(e) => setDraft((p) => ({ ...p, catatan: e.target.value }))}
                    placeholder="Tetap semangat dalam belajar dan terus tingkatkan prestasimu!"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded"
                  />
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Keterangan Kenaikan Kelas
                    </h3>
                    {isSemesterSatu(draft.semester || school.semester) && (
                      <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                        Disembunyikan di rapor (Semester 1)
                      </span>
                    )}
                  </div>
                  {isSemesterSatu(draft.semester || school.semester) ? (
                    <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded px-3 py-2">
                      Karena <strong>Semester 1 (Ganjil)</strong> dipilih, kotak{' '}
                      <strong>Keterangan Kenaikan Kelas</strong> tidak akan muncul di hasil
                      pratinjau maupun cetakan rapor. Ubah Semester ke <strong>2 (Genap)</strong>{' '}
                      jika ingin menampilkannya.
                    </p>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={
                          KENAIKAN_KELAS_PRESETS.includes(
                            kenaikanKelas as (typeof KENAIKAN_KELAS_PRESETS)[number]
                          )
                            ? kenaikanKelas
                            : '__custom__'
                        }
                        onChange={(e) => {
                          if (e.target.value !== '__custom__') {
                            setKenaikanKelas(e.target.value);
                          }
                        }}
                        aria-label="Pilihan Keterangan Kenaikan Kelas"
                        className="px-3 py-1.5 text-xs border border-slate-200 rounded bg-white sm:w-[210px]"
                      >
                        {KENAIKAN_KELAS_PRESETS.map((preset) => (
                          <option key={preset} value={preset}>
                            {preset}
                          </option>
                        ))}
                        <option value="__custom__">Ketik Manual...</option>
                      </select>
                      <input
                        type="text"
                        maxLength={120}
                        value={kenaikanKelas}
                        onChange={(e) => setKenaikanKelas(e.target.value)}
                        placeholder="Contoh: Naik ke kelas XI"
                        className="flex-1 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <KotaTanggalEditor
                    value={effectiveSchool.kotaTanggal}
                    onSave={handleSaveKotaTanggal}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official 2-Page Printable Preview (Always printed!) */}
      <div
        ref={printContainerRef}
        className="print-only-container bg-slate-200/75 p-4 sm:p-6 rounded-lg overflow-x-auto print:overflow-visible print:bg-transparent print:p-0 print:rounded-none"
      >
        <PrintableKelasXReportSheet
          student={draft}
          school={effectiveSchool}
          subjects={subjects}
          paperSize={paperSize}
          fontSize={fontSize}
          showQrSignatures={showQrSignatures}
          startPageNumber={startPageNo}
          kenaikanKelas={kenaikanKelas}
          ekskulPredicates={ekskulPredicates}
        />
      </div>
    </div>
  );
}
