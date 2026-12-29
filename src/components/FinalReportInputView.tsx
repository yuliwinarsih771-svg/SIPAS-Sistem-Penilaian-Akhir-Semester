import { useEffect, useMemo, useRef, useState } from 'react';
import type { Row } from 'write-excel-file/browser';
import {
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  ListChecks,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { KelasXFormatPanel } from './KelasXFormatPanel';
import { KotaTanggalEditor } from './KotaTanggalEditor';
import { KepalaSekolahEditor } from './KepalaSekolahEditor';
import { loadKotaTanggalOverride, saveKotaTanggalOverride } from '../utils/kotaTanggal';
import {
  buildKurikulumMerdekaFaseFSubjects,
  getDefaultRaporEnrolledSubjectIds,
  isPilihanSubject,
  PILIHAN_SUBJECT_GROUP,
  WAJIB_SUBJECT_GROUP,
} from '../constants/defaultData';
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
  isAutoCompetencyNote,
  resolveCompetencyNote,
  suggestCompetencyNote,
  suggestWaliKelasNote,
} from '../utils/calculations';

interface FinalReportInputViewProps {
  students: Student[];
  subjects: Subject[];
  school: SchoolConfig;
  selectedClass: string;
  availableClasses: string[];
  waliKelasAccounts?: WaliKelasAccount[];
  onSelectClass: (className: string) => void;
  onCreateStudentReport: (studentData: Omit<Student, 'id'>) => Promise<Student>;
  onSaveExistingStudent: (updated: Student) => Promise<void>;
  onUpdateSubjects?: (subjects: Subject[]) => void;
  onSaveSubjectsNow?: (subjects: Subject[]) => Promise<void>;
  onPrintFinalReport?: (studentId: string) => void;
  onUpdateKotaTanggal?: (nextKotaTanggal: string) => void;
  onUpdateKepalaSekolah?: (next: { nama: string; nip: string }) => void;
  printActionLabel?: string;
  externalTarget?: { mode: 'new' | 'existing'; studentId?: string; nonce: number } | null;
  lockIdentityFields?: boolean;
  lockNewStudentMode?: boolean;
  lockedDefaultName?: string;
}

const DEFAULT_KOKURIKULER_SAMPLE =
  'Pada semester ini, ananda menunjukkan capaian yang sangat baik dalam penguatan profil lulusan, yang ditunjukkan melalui kegiatan kokurikuler sekolah.\n' +
  'Pada dimensi kewargaan, ananda mahir dalam subdimensi kewargaan lokal.\n' +
  'Pada dimensi kreativitas, ananda mahir dalam subdimensi karya.\n' +
  'Pada dimensi komunikasi, ananda mahir dalam subdimensi membaca, menulis.';

function createBlankStudentDraft(school: SchoolConfig, subjects: Subject[], defaultKelas: string): Student {
  return {
    id: '__new_draft__',
    name: '',
    nis: '',
    nisn: '',
    kelas: defaultKelas || school.kelas || 'XI-1',
    namaSekolah: school.namaSekolah || '',
    alamatSekolah: school.alamatSekolah || '',
    fase: school.fase || 'F',
    semester: school.semester || '1',
    tahunPelajaran: school.tahunPelajaran || '2025/2026',
    enrolledSubjectIds: getDefaultRaporEnrolledSubjectIds(subjects),
    scores: {},
    finalScores: {},
    competencyNotes: {},
    attendance: { sakit: 0, izin: 0, tanpaKeterangan: 0 },
    catatan: '',
    kokurikuler: '',
    ekstrakurikuler: [],
    tanggapanOrangTua: '',
  };
}

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') return line.split('\t').map((c) => c.trim());
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseEkskulText(raw: string): EkstrakurikulerItem[] {
  if (!raw.trim()) return [];
  return raw
    .split(/;|\|/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 10)
    .map((entry) => {
      const colonIdx = entry.indexOf(':');
      if (colonIdx > 0) {
        return {
          name: entry.slice(0, colonIdx).trim().slice(0, 120),
          description: entry.slice(colonIdx + 1).trim().slice(0, 300),
        };
      }
      return { name: entry.slice(0, 120), description: '' };
    });
}

interface ParsedBatchReportRow {
  name: string;
  nis: string;
  nisn: string;
  namaSekolah?: string;
  alamatSekolah?: string;
  kelas: string;
  fase?: string;
  semester?: string;
  tahunPelajaran?: string;
  finalScores: Record<string, number>;
  competencyNotes: Record<string, string>;
  enrolledSubjectIds: string[];
  kokurikuler?: string;
  ekstrakurikuler?: EkstrakurikulerItem[];
  attendance: { sakit: number; izin: number; tanpaKeterangan: number };
  catatan: string;
  tanggapanOrangTua?: string;
}

function parseBatchRows(
  rows: string[][],
  subjects: Subject[],
  school: SchoolConfig,
  fallbackClass: string
): ParsedBatchReportRow[] {
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length < 2) return [];

  const headerRow = nonEmpty[0];
  const normHeaders = headerRow.map(normalizeHeaderKey);

  const findCol = (candidates: string[]) =>
    normHeaders.findIndex((h) => candidates.some((c) => h === c));

  const idxName = findCol(['namamurid', 'nama', 'namasiswa', 'namalengkap']);
  const idxNis = findCol(['nis']);
  const idxNisn = findCol(['nisn']);
  const idxNisNisn = findCol(['nisnisn']);
  const idxSekolah = findCol(['sekolah', 'namasekolah']);
  const idxAlamat = findCol(['alamat', 'alamatsekolah']);
  const idxKelas = findCol(['kelas', 'rombel']);
  const idxFase = findCol(['fase']);
  const idxSemester = findCol(['semester', 'smt']);
  const idxTahun = findCol(['tahunajaran', 'tahunpelajaran', 'tahun']);
  const idxKokurikuler = findCol(['kokurikuler']);
  const idxEkskul = findCol(['ekstrakurikuler', 'ekskul']);
  const idxSakit = findCol(['sakit']);
  const idxIzin = findCol(['izin']);
  const idxAlfa = findCol(['tanpaketerangan', 'alfa', 'alpha']);
  const idxCatatan = findCol(['catatanwalikelas', 'catatan']);
  const idxTanggapan = findCol(['tanggapanorangtuawalimurid', 'tanggapanorangtua', 'tanggapan']);

  // Map column index -> Subject
  const subjectColMap = new Map<number, Subject>();
  normHeaders.forEach((normH, colIdx) => {
    if (!normH) return;
    const matched = subjects.find((s) => {
      const sNorm = normalizeHeaderKey(s.name);
      const idNorm = normalizeHeaderKey(s.id);
      return (
        normH === sNorm ||
        normH === idNorm ||
        normH === `nilai${sNorm}` ||
        normH === `nilaiakhir${sNorm}`
      );
    });
    if (matched) subjectColMap.set(colIdx, matched);
  });

  const results: ParsedBatchReportRow[] = [];
  const effectiveNameCol = idxName >= 0 ? idxName : 0;

  for (let r = 1; r < nonEmpty.length; r++) {
    const cols = nonEmpty[r];
    const name = (cols[effectiveNameCol] ?? '').trim().toUpperCase();
    if (!name) continue;

    let nis = idxNis >= 0 ? (cols[idxNis] ?? '').trim() : '';
    let nisn = idxNisn >= 0 ? (cols[idxNisn] ?? '').trim() : '';
    if ((!nis || !nisn) && idxNisNisn >= 0 && cols[idxNisNisn]) {
      const parts = cols[idxNisNisn].split('/').map((p) => p.trim());
      if (!nis) nis = parts[0] || '-';
      if (!nisn) nisn = parts[1] || '';
    }

    const finalScores: Record<string, number> = {};
    const competencyNotes: Record<string, string> = {};
    const enrolledIds: string[] = [];

    for (const [colIdx, subj] of subjectColMap.entries()) {
      const rawCell = (cols[colIdx] ?? '').replace(',', '.').trim();
      if (!rawCell) continue;
      const num = Number(rawCell);
      if (!Number.isNaN(num) && Number.isFinite(num)) {
        const clamped = Number(Math.max(0, Math.min(100, num)).toFixed(2));
        finalScores[subj.id] = clamped;
        competencyNotes[subj.id] = suggestCompetencyNote(
          subj.name,
          clamped,
          school.kkmDefault,
          false
        );
        enrolledIds.push(subj.id);
      }
    }

    const wajibIds = subjects
      .filter((s) => !s.group.toLowerCase().includes('pilihan'))
      .map((s) => s.id);
    const mergedEnrolled =
      enrolledIds.length > 0
        ? subjects
            .filter((s) => wajibIds.includes(s.id) || enrolledIds.includes(s.id))
            .map((s) => s.id)
        : subjects.map((s) => s.id);

    const sakit = Math.max(0, Math.min(365, Math.floor(Number(cols[idxSakit] ?? 0) || 0)));
    const izin = Math.max(0, Math.min(365, Math.floor(Number(cols[idxIzin] ?? 0) || 0)));
    const tanpaKeterangan = Math.max(
      0,
      Math.min(365, Math.floor(Number(cols[idxAlfa] ?? 0) || 0))
    );

    const kelas = (idxKelas >= 0 ? (cols[idxKelas] ?? '').trim() : '') || fallbackClass;
    const rawKokurikuler = idxKokurikuler >= 0 ? (cols[idxKokurikuler] ?? '').trim() : '';
    const rawEkskul = idxEkskul >= 0 ? (cols[idxEkskul] ?? '').trim() : '';
    const rawCatatan = idxCatatan >= 0 ? (cols[idxCatatan] ?? '').trim() : '';
    const rawTanggapan = idxTanggapan >= 0 ? (cols[idxTanggapan] ?? '').trim() : '';

    const vals = Object.values(finalScores);
    const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;

    results.push({
      name,
      nis: nis || '-',
      nisn,
      ...(idxSekolah >= 0 && cols[idxSekolah]?.trim()
        ? { namaSekolah: cols[idxSekolah].trim().toUpperCase() }
        : {}),
      ...(idxAlamat >= 0 && cols[idxAlamat]?.trim()
        ? { alamatSekolah: cols[idxAlamat].trim().toUpperCase() }
        : {}),
      kelas,
      ...(idxFase >= 0 && cols[idxFase]?.trim() ? { fase: cols[idxFase].trim() } : {}),
      ...(idxSemester >= 0 && cols[idxSemester]?.trim()
        ? { semester: cols[idxSemester].trim() }
        : {}),
      ...(idxTahun >= 0 && cols[idxTahun]?.trim()
        ? { tahunPelajaran: cols[idxTahun].trim() }
        : {}),
      finalScores,
      competencyNotes,
      enrolledSubjectIds: mergedEnrolled,
      ...(rawKokurikuler ? { kokurikuler: rawKokurikuler } : {}),
      ...(rawEkskul ? { ekstrakurikuler: parseEkskulText(rawEkskul) } : {}),
      attendance: { sakit, izin, tanpaKeterangan },
      catatan: rawCatatan || suggestWaliKelasNote(avg, sakit + izin + tanpaKeterangan),
      ...(rawTanggapan ? { tanggapanOrangTua: rawTanggapan } : {}),
    });
  }

  return results;
}

export function FinalReportInputView({
  students,
  subjects,
  school,
  selectedClass,
  availableClasses,
  waliKelasAccounts = [],
  onSelectClass,
  onCreateStudentReport,
  onSaveExistingStudent,
  onUpdateSubjects,
  onSaveSubjectsNow,
  onPrintFinalReport,
  onUpdateKotaTanggal,
  onUpdateKepalaSekolah,
  printActionLabel,
  externalTarget,
  lockIdentityFields = false,
  lockNewStudentMode = false,
  lockedDefaultName,
}: FinalReportInputViewProps) {
  const forceExistingMode = lockNewStudentMode || (lockIdentityFields && students.length > 0);
  const [inputMode, setInputMode] = useState<'single' | 'batch'>('single');
  const [entryTarget, setEntryTarget] = useState<'new' | 'existing' | 'kelas_x'>(() =>
    forceExistingMode ? 'existing' : 'new'
  );
  const [selectedExistingId, setSelectedExistingId] = useState<string>(students[0]?.id ?? '');
  const [autoSyncCompetency, setAutoSyncCompetency] = useState(true);
  const [localKotaTanggal, setLocalKotaTanggal] = useState<string | null>(() =>
    onUpdateKotaTanggal ? null : loadKotaTanggalOverride()
  );

  const effectiveKotaTanggal = localKotaTanggal ?? school.kotaTanggal;
  const effectiveSchoolConfig = useMemo(
    () => ({ ...school, kotaTanggal: effectiveKotaTanggal }),
    [school, effectiveKotaTanggal]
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

  const defaultKelas =
    selectedClass !== 'ALL' ? selectedClass : availableClasses[0] || school.kelas || 'XI-1';

  const [draft, setDraft] = useState<Student>(() => {
    const blank = createBlankStudentDraft(school, subjects, defaultKelas);
    if (lockIdentityFields && !forceExistingMode && lockedDefaultName) {
      return { ...blank, name: lockedDefaultName.trim().toUpperCase() };
    }
    return blank;
  });
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Quick inline subject add states
  const [newWajibName, setNewWajibName] = useState('');
  const [newPilihanName, setNewPilihanName] = useState('');
  const [showPilihanSelector, setShowPilihanSelector] = useState(false);

  // Batch import states
  const [batchText, setBatchText] = useState('');
  const [batchManualRows, setBatchManualRows] = useState<ParsedBatchReportRow[] | null>(null);
  const [batchFileName, setBatchFileName] = useState<string | null>(null);
  const [batchDuplicateMode, setBatchDuplicateMode] = useState<'update' | 'skip' | 'add'>('update');
  const [batchSaving, setBatchSaving] = useState(false);
  const [savingSubjectsGroup, setSavingSubjectsGroup] = useState<'wajib' | 'pilihan' | null>(null);
  const [subjectsDirtyGroup, setSubjectsDirtyGroup] = useState<{ wajib: boolean; pilihan: boolean }>({
    wajib: false,
    pilihan: false,
  });
  const [subjectFeedback, setSubjectFeedback] = useState<{
    group: 'wajib' | 'pilihan';
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const subjectsLatestRef = useRef<Subject[]>(subjects);
  subjectsLatestRef.current = subjects;
  const pendingAddedSubjectIdsRef = useRef<string[]>([]);

  const hasWajibPilihanStructure = useMemo(
    () =>
      subjects.some((s) => s.group.toLowerCase().includes('wajib')) &&
      subjects.some((s) => s.group.toLowerCase().includes('pilihan')),
    [subjects]
  );

  const classStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    const targetCls = selectedClass.trim().toLowerCase();
    return students.filter((s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls);
  }, [students, selectedClass, school.kelas]);

  useEffect(() => {
    if (lockIdentityFields && inputMode !== 'single') {
      setInputMode('single');
    }
    if (forceExistingMode && entryTarget !== 'existing') {
      setEntryTarget('existing');
    }
  }, [lockIdentityFields, inputMode, forceExistingMode, entryTarget]);

  useEffect(() => {
    if (!externalTarget) return;
    setInputMode('single');
    setStatusMessage(null);
    setErrorMessage(null);
    if (externalTarget.mode === 'new' && !forceExistingMode) {
      setEntryTarget('new');
      const blank = createBlankStudentDraft(school, subjects, defaultKelas);
      setDraft(
        lockIdentityFields && lockedDefaultName
          ? { ...blank, name: lockedDefaultName.trim().toUpperCase() }
          : blank
      );
    } else {
      setEntryTarget('existing');
      if (externalTarget.studentId) {
        setSelectedExistingId(externalTarget.studentId);
      } else if (students[0]?.id) {
        setSelectedExistingId(students[0].id);
      }
    }
  }, [externalTarget, forceExistingMode, lockIdentityFields, lockedDefaultName]);

  useEffect(() => {
    if (entryTarget === 'existing') {
      const target =
        classStudents.find((s) => s.id === selectedExistingId) ?? classStudents[0] ?? students[0];
      if (target) {
        setSelectedExistingId(target.id);
        setDraft({
          ...target,
          enrolledSubjectIds:
            target.enrolledSubjectIds.length > 0
              ? target.enrolledSubjectIds
              : subjects.map((s) => s.id),
          finalScores: { ...(target.finalScores ?? {}) },
          competencyNotes: { ...(target.competencyNotes ?? {}) },
          ekstrakurikuler: [...(target.ekstrakurikuler ?? [])],
        });
      }
    }
  }, [entryTarget, selectedExistingId, classStudents, students]);

  const enrolledSet = useMemo(() => {
    if (!draft.enrolledSubjectIds || draft.enrolledSubjectIds.length === 0) {
      return new Set(subjects.map((s) => s.id));
    }
    return new Set(draft.enrolledSubjectIds);
  }, [draft.enrolledSubjectIds, subjects]);

  const wajibSubjects = useMemo(
    () => subjects.filter((s) => !isPilihanSubject(s)),
    [subjects]
  );

  const pilihanSubjects = useMemo(
    () => subjects.filter((s) => isPilihanSubject(s)),
    [subjects]
  );

  const visibleWajibSubjects = useMemo(
    () => wajibSubjects.filter((s) => enrolledSet.has(s.id)),
    [wajibSubjects, enrolledSet]
  );

  const visiblePilihanSubjects = useMemo(
    () => pilihanSubjects.filter((s) => enrolledSet.has(s.id)),
    [pilihanSubjects, enrolledSet]
  );

  const visibleAllSubjects = useMemo(
    () => [...visibleWajibSubjects, ...visiblePilihanSubjects],
    [visibleWajibSubjects, visiblePilihanSubjects]
  );

  const summaryStats = useMemo(() => {
    let sum = 0;
    let count = 0;
    for (const subj of visibleAllSubjects) {
      const val = getFinalSubjectScore(draft, subj.id);
      if (val !== null) {
        sum += val;
        count += 1;
      }
    }
    return {
      average: count > 0 ? sum / count : null,
      completedCount: count,
      totalSubjects: visibleAllSubjects.length,
      pageCount: visibleAllSubjects.length > 8 ? 3 : 2,
    };
  }, [visibleAllSubjects, draft]);

  const matchedWali = useMemo(() => {
    const cls = (draft.kelas || school.kelas || '').trim();
    return resolveWaliAccountForClass(
      waliKelasAccounts,
      cls,
      draft.tahunPelajaran || school.tahunPelajaran
    );
  }, [waliKelasAccounts, draft.kelas, draft.tahunPelajaran, school.kelas, school.tahunPelajaran]);

  const effectiveWaliName = matchedWali?.fullName || school.waliKelasNama || '-';
  const effectiveWaliNip = matchedWali?.nip || school.waliKelasNip || '-';

  const parsedBatchPreview = useMemo(() => {
    if (batchManualRows !== null) return batchManualRows;
    if (!batchText.trim()) return [];
    const lines = batchText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];
    const delimiter = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
    const rows = lines.map((line) => splitDelimitedLine(line, delimiter));
    return parseBatchRows(rows, subjects, school, defaultKelas);
  }, [batchManualRows, batchText, subjects, school, defaultKelas]);

  async function handleApplyFaseFPreset() {
    if (!onUpdateSubjects && !onSaveSubjectsNow) return;
    const nextSubjects = buildKurikulumMerdekaFaseFSubjects(subjectsLatestRef.current);
    subjectsLatestRef.current = nextSubjects;
    onUpdateSubjects?.(nextSubjects);
    setDraft((prev) => ({
      ...prev,
      enrolledSubjectIds: getDefaultRaporEnrolledSubjectIds(nextSubjects),
    }));
    if (onSaveSubjectsNow) {
      setSavingSubjectsGroup('wajib');
      try {
        await onSaveSubjectsNow(nextSubjects);
        setSubjectsDirtyGroup({ wajib: false, pilihan: false });
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan struktur mata pelajaran Wajib & Pilihan.'
        );
        return;
      } finally {
        setSavingSubjectsGroup(null);
      }
    }
    setStatusMessage(
      'Struktur mata pelajaran Mata Pelajaran Wajib (1–9) & Mata Pelajaran Pilihan (1–5) telah diterapkan dan disimpan.'
    );
    setErrorMessage(null);
  }

  function buildQuickSubject(
    groupName: string,
    cleaned: string,
    existingList: Subject[]
  ): Subject {
    const slug = cleaned
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24);
    const id = existingList.some((s) => s.id === slug)
      ? `${slug}_${Date.now().toString(36)}`
      : slug || `mapel_${Date.now().toString(36)}`;

    return {
      id,
      name: cleaned,
      group: groupName,
      order: existingList.length + 1,
      teacherUsername: `guru_${id.slice(0, 20)}`,
      teacherEmail: '',
      teacherName: `Guru ${cleaned}`,
      teacherNip: '',
    };
  }

  function handleAddQuickSubject(
    groupName: string,
    rawName: string,
    clearFn: () => void,
    groupKey: 'wajib' | 'pilihan'
  ) {
    if (!onUpdateSubjects && !onSaveSubjectsNow) return;
    const cleaned = rawName.trim();
    if (!cleaned) {
      setSubjectFeedback({
        group: groupKey,
        type: 'error',
        message: 'Ketik nama mata pelajaran terlebih dahulu sebelum menambahkan.',
      });
      return;
    }
    const baseSubjects = subjectsLatestRef.current;
    const newSubj = buildQuickSubject(groupName, cleaned, baseSubjects);
    const nextSubjects = [...baseSubjects, newSubj];
    subjectsLatestRef.current = nextSubjects;
    if (!pendingAddedSubjectIdsRef.current.includes(newSubj.id)) {
      pendingAddedSubjectIdsRef.current = [...pendingAddedSubjectIdsRef.current, newSubj.id];
    }
    onUpdateSubjects?.(nextSubjects);
    setDraft((prev) => ({
      ...prev,
      enrolledSubjectIds: [...(prev.enrolledSubjectIds ?? baseSubjects.map((s) => s.id)), newSubj.id],
    }));
    clearFn();
    setSubjectsDirtyGroup((prev) => ({ ...prev, [groupKey]: true }));
    setSubjectFeedback({
      group: groupKey,
      type: 'success',
      message: `Mata pelajaran "${cleaned}" ditambahkan ke daftar. Klik tombol Simpan di samping untuk menyimpan perubahan.`,
    });
    setStatusMessage(`Mata pelajaran "${cleaned}" ditambahkan ke ${groupName}.`);
    setErrorMessage(null);
  }

  async function handleSaveSubjectsGroup(groupKey: 'wajib' | 'pilihan') {
    if (!onUpdateSubjects && !onSaveSubjectsNow) return;
    const groupName = groupKey === 'wajib' ? WAJIB_SUBJECT_GROUP : PILIHAN_SUBJECT_GROUP;
    const rawPendingName = groupKey === 'wajib' ? newWajibName : newPilihanName;
    const cleanedPending = rawPendingName.trim();

    let nextSubjects = subjectsLatestRef.current;

    if (cleanedPending) {
      const newSubj = buildQuickSubject(groupName, cleanedPending, nextSubjects);
      nextSubjects = [...nextSubjects, newSubj];
      subjectsLatestRef.current = nextSubjects;
      if (!pendingAddedSubjectIdsRef.current.includes(newSubj.id)) {
        pendingAddedSubjectIdsRef.current = [...pendingAddedSubjectIdsRef.current, newSubj.id];
      }
      setDraft((prev) => ({
        ...prev,
        enrolledSubjectIds: [
          ...(prev.enrolledSubjectIds ?? subjectsLatestRef.current.map((s) => s.id)),
          newSubj.id,
        ],
      }));
      if (groupKey === 'wajib') {
        setNewWajibName('');
      } else {
        setNewPilihanName('');
      }
      onUpdateSubjects?.(nextSubjects);
    }

    if (nextSubjects.length === 0) {
      setSubjectFeedback({
        group: groupKey,
        type: 'error',
        message: 'Belum ada mata pelajaran untuk disimpan.',
      });
      return;
    }

    setSavingSubjectsGroup(groupKey);
    setErrorMessage(null);
    setSubjectFeedback(null);

    try {
      if (onSaveSubjectsNow) {
        await onSaveSubjectsNow(nextSubjects);
      } else if (onUpdateSubjects) {
        onUpdateSubjects(nextSubjects);
      }

      if (entryTarget === 'existing' && pendingAddedSubjectIdsRef.current.length > 0) {
        const persistedTarget = students.find((s) => s.id === selectedExistingId);
        if (
          persistedTarget &&
          Array.isArray(persistedTarget.enrolledSubjectIds) &&
          persistedTarget.enrolledSubjectIds.length > 0
        ) {
          const mergedSet = new Set(persistedTarget.enrolledSubjectIds);
          let addedToStudent = false;
          for (const addedId of pendingAddedSubjectIdsRef.current) {
            if (!mergedSet.has(addedId)) {
              mergedSet.add(addedId);
              addedToStudent = true;
            }
          }
          if (addedToStudent) {
            await onSaveExistingStudent({
              ...persistedTarget,
              enrolledSubjectIds: Array.from(mergedSet),
            });
          }
        }
      }

      pendingAddedSubjectIdsRef.current = [];
      setSubjectsDirtyGroup((prev) => ({ ...prev, [groupKey]: false }));
      const label =
        groupKey === 'wajib' ? 'Mata Pelajaran Wajib' : 'Mata Pelajaran Pilihan';
      const detail = cleanedPending
        ? `Perubahan dan mata pelajaran baru "${cleanedPending}" pada ${label} berhasil disimpan.`
        : `Perubahan daftar ${label} berhasil disimpan.`;
      setSubjectFeedback({
        group: groupKey,
        type: 'success',
        message: detail,
      });
      setStatusMessage(detail);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan perubahan daftar mata pelajaran.';
      setSubjectFeedback({
        group: groupKey,
        type: 'error',
        message: msg,
      });
      setErrorMessage(msg);
    } finally {
      setSavingSubjectsGroup(null);
    }
  }

  function handleSwitchTarget(nextTarget: 'new' | 'existing' | 'kelas_x') {
    if (forceExistingMode && nextTarget !== 'existing') return;
    setEntryTarget(nextTarget);
    setStatusMessage(null);
    setErrorMessage(null);
    if (nextTarget === 'new') {
      const blank = createBlankStudentDraft(school, subjects, defaultKelas);
      setDraft(
        lockIdentityFields && lockedDefaultName
          ? { ...blank, name: lockedDefaultName.trim().toUpperCase() }
          : blank
      );
    }
  }

  function handleFinalScoreChange(subject: Subject, raw: string) {
    setStatusMessage(null);
    setErrorMessage(null);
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

      const nextDraft: Student = {
        ...prev,
        finalScores: nextFinalScores,
      };

      if (autoSyncCompetency) {
        const currentNote = prev.competencyNotes?.[subject.id];
        if (isAutoCompetencyNote(subject.name, currentNote, school.kkmDefault)) {
          const nextFinal = getFinalSubjectScore(nextDraft, subject.id);
          const nextNotes = { ...(prev.competencyNotes ?? {}) };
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
          nextDraft.competencyNotes = nextNotes;
        }
      }

      return nextDraft;
    });
  }

  function handleCompetencyChange(subjectId: string, value: string) {
    setStatusMessage(null);
    setErrorMessage(null);
    setDraft((prev) => {
      const nextNotes = { ...(prev.competencyNotes ?? {}) };
      if (value === '') {
        delete nextNotes[subjectId];
      } else {
        nextNotes[subjectId] = value;
      }
      return { ...prev, competencyNotes: nextNotes };
    });
  }

  function handleToggleSubjectEnrolled(subjectId: string) {
    setDraft((prev) => {
      const currentSet = new Set(
        prev.enrolledSubjectIds && prev.enrolledSubjectIds.length > 0
          ? prev.enrolledSubjectIds
          : subjects.map((s) => s.id)
      );
      if (currentSet.has(subjectId)) {
        if (currentSet.size <= 1) return prev;
        currentSet.delete(subjectId);
      } else {
        currentSet.add(subjectId);
      }
      return {
        ...prev,
        enrolledSubjectIds: subjects.filter((s) => currentSet.has(s.id)).map((s) => s.id),
      };
    });
  }

  function handleAutoFillAllDescriptions() {
    setDraft((prev) => {
      const nextNotes = { ...(prev.competencyNotes ?? {}) };
      for (const subj of visibleAllSubjects) {
        const effectiveFinal = getFinalSubjectScore(prev, subj.id);
        if (
          !nextNotes[subj.id]?.trim() ||
          isAutoCompetencyNote(subj.name, nextNotes[subj.id], school.kkmDefault)
        ) {
          nextNotes[subj.id] = suggestCompetencyNote(
            subj.name,
            effectiveFinal,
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
        kokurikuler: prev.kokurikuler?.trim()
          ? prev.kokurikuler
          : DEFAULT_KOKURIKULER_SAMPLE,
        catatan: prev.catatan?.trim()
          ? prev.catatan
          : suggestWaliKelasNote(summaryStats.average, totalAbs),
      };
    });
    setStatusMessage('Capaian Kompetensi, Kokurikuler, dan Catatan Wali Kelas telah dilengkapi.');
  }

  function buildMaterializedStudentPayload(): Student {
    const nextNotes = { ...(draft.competencyNotes ?? {}) };
    if (autoSyncCompetency) {
      for (const subj of visibleAllSubjects) {
        const effectiveFinal = getFinalSubjectScore(draft, subj.id);
        const resolved = resolveCompetencyNote(
          subj.name,
          nextNotes[subj.id],
          effectiveFinal,
          school.kkmDefault
        );
        if (resolved) {
          nextNotes[subj.id] = resolved;
        }
      }
    }

    const totalAbs =
      draft.attendance.sakit + draft.attendance.izin + draft.attendance.tanpaKeterangan;

    const lockedOriginal =
      lockIdentityFields && entryTarget === 'existing'
        ? students.find((s) => s.id === selectedExistingId) ?? students[0]
        : undefined;

    return {
      ...draft,
      name: lockedOriginal
        ? lockedOriginal.name
        : lockIdentityFields && lockedDefaultName
          ? lockedDefaultName.trim().toUpperCase()
          : draft.name.trim().toUpperCase(),
      nis: lockedOriginal ? lockedOriginal.nis : draft.nis.trim() || '-',
      nisn: lockedOriginal ? (lockedOriginal.nisn ?? '') : draft.nisn.trim(),
      kelas: draft.kelas.trim() || defaultKelas,
      competencyNotes: nextNotes,
      catatan:
        draft.catatan.trim() || suggestWaliKelasNote(summaryStats.average, totalAbs),
      ekstrakurikuler: (draft.ekstrakurikuler ?? []).filter(
        (row) => row.name.trim() || row.description.trim()
      ),
    };
  }

  async function saveCurrentForm(andPrint: boolean) {
    if (!draft.name.trim()) {
      setErrorMessage('Nama Murid wajib diisi sebelum menyimpan data rapor.');
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const prepared = buildMaterializedStudentPayload();

      if (entryTarget === 'new') {
        const { id: _ignored, ...createPayload } = prepared;
        const created = await onCreateStudentReport(createPayload);
        setStatusMessage(
          `Rapor jadi untuk siswa baru ${created.name} (${created.kelas}) berhasil disimpan.`
        );
        if (andPrint && onPrintFinalReport) {
          onPrintFinalReport(created.id);
          return;
        }
        // Keep created student visible when identity is locked; otherwise reset blank form
        if (lockIdentityFields) {
          setEntryTarget('existing');
          setSelectedExistingId(created.id);
          setDraft(created);
        } else {
          setDraft(createBlankStudentDraft(school, subjects, prepared.kelas));
        }
      } else {
        await onSaveExistingStudent(prepared);
        setDraft(prepared);
        setStatusMessage(
          `Data rapor jadi ${prepared.name} (${prepared.kelas}) berhasil diperbarui.`
        );
        if (andPrint && onPrintFinalReport) {
          onPrintFinalReport(prepared.id);
        }
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan data rapor jadi.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadBatchTemplate() {
    const headerNames = [
      'Nama Murid',
      'NIS',
      'NISN',
      'Sekolah',
      'Alamat',
      'Kelas',
      'Fase',
      'Semester',
      'Tahun Ajaran',
      ...subjects.map((s) => s.name),
      'Kokurikuler',
      'Ekstrakurikuler',
      'Sakit',
      'Izin',
      'Tanpa Keterangan',
      'Catatan Wali Kelas',
      'Tanggapan Orang Tua',
    ];

    const headerRow: Row = headerNames.map((title) => ({
      value: title,
      fontWeight: 'bold',
      backgroundColor: '#1E3A8A',
      color: '#FFFFFF',
      align: 'center',
      wrap: true,
    }));

    const sampleRow: Row = [
      { value: 'CONTOH SISWA RAPOR', type: String },
      { value: '13154', type: String },
      { value: '0097890979', type: String },
      { value: school.namaSekolah, type: String },
      { value: school.alamatSekolah, type: String },
      { value: defaultKelas, type: String },
      { value: school.fase || 'F', type: String },
      { value: school.semester || '1', type: String },
      { value: school.tahunPelajaran || '2025/2026', type: String },
      ...subjects.map((_, idx) => ({ value: 82 + (idx % 8), type: Number })),
      { value: DEFAULT_KOKURIKULER_SAMPLE, type: String },
      { value: 'Pramuka: Sangat baik dan aktif mengikuti latihan rutin', type: String },
      { value: 0, type: Number },
      { value: 1, type: Number },
      { value: 0, type: Number },
      { value: 'Keep learning... keep trying... keep humble. Success is yours.', type: String },
      { value: '', type: String },
    ];

    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile([headerRow, sampleRow], {
        sheet: 'Input_Rapor_Jadi',
        stickyRowsCount: 1,
        columns: headerNames.map((_, idx) => ({
          width: idx === 0 ? 28 : idx < 9 ? 16 : 14,
        })),
      }).toFile('Templat_Input_Data_Rapor_Jadi.xlsx');
      setStatusMessage('Templat Excel Input Data Rapor Jadi (.xlsx) berhasil diunduh.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal membuat file Excel.');
    }
  }

  async function handleBatchFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        const { default: readXlsxFile } = await import('read-excel-file/browser');
        const sheets = await readXlsxFile(file);
        const nonEmptySheet =
          sheets.find((s) =>
            s.data.some((row) => row.some((cell) => cell !== null && String(cell).trim() !== ''))
          ) ?? sheets[0];
        if (!nonEmptySheet) {
          setErrorMessage('File Excel kosong.');
          e.target.value = '';
          return;
        }
        const stringRows = nonEmptySheet.data.map((row) =>
          row.map((cell) => (cell === null || cell === undefined ? '' : String(cell).trim()))
        );
        const parsed = parseBatchRows(stringRows, subjects, school, defaultKelas);
        setBatchManualRows(parsed);
        setBatchFileName(file.name);
        setBatchText(stringRows.map((r) => r.join('\t')).join('\n'));
      } else {
        const txt = await file.text();
        setBatchManualRows(null);
        setBatchFileName(file.name);
        setBatchText(txt);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal membaca file.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleBatchSaveAll() {
    if (parsedBatchPreview.length === 0) return;
    setBatchSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    try {
      for (const item of parsedBatchPreview) {
        const existing =
          batchDuplicateMode === 'add'
            ? undefined
            : students.find((st) => {
                const sameNis =
                  item.nis !== '-' && st.nis !== '-' && st.nis.toLowerCase() === item.nis.toLowerCase();
                const sameNameClass =
                  st.name.toLowerCase() === item.name.toLowerCase() &&
                  st.kelas.toLowerCase() === item.kelas.toLowerCase();
                return sameNis || sameNameClass;
              });

        if (existing) {
          if (batchDuplicateMode === 'skip') {
            skippedCount += 1;
            continue;
          }
          const updated: Student = {
            ...existing,
            name: item.name,
            nis: item.nis !== '-' ? item.nis : existing.nis,
            nisn: item.nisn || existing.nisn,
            kelas: item.kelas,
            namaSekolah: item.namaSekolah || existing.namaSekolah,
            alamatSekolah: item.alamatSekolah || existing.alamatSekolah,
            fase: item.fase || existing.fase,
            semester: item.semester || existing.semester,
            tahunPelajaran: item.tahunPelajaran || existing.tahunPelajaran,
            enrolledSubjectIds:
              item.enrolledSubjectIds.length > 0
                ? item.enrolledSubjectIds
                : existing.enrolledSubjectIds,
            finalScores: { ...(existing.finalScores ?? {}), ...item.finalScores },
            competencyNotes: { ...(existing.competencyNotes ?? {}), ...item.competencyNotes },
            attendance: item.attendance,
            catatan: item.catatan || existing.catatan,
            kokurikuler: item.kokurikuler || existing.kokurikuler,
            ekstrakurikuler:
              item.ekstrakurikuler && item.ekstrakurikuler.length > 0
                ? item.ekstrakurikuler
                : existing.ekstrakurikuler,
            tanggapanOrangTua: item.tanggapanOrangTua ?? existing.tanggapanOrangTua,
          };
          await onSaveExistingStudent(updated);
          updatedCount += 1;
        } else {
          await onCreateStudentReport({
            name: item.name,
            nis: item.nis,
            nisn: item.nisn,
            kelas: item.kelas,
            namaSekolah: item.namaSekolah,
            alamatSekolah: item.alamatSekolah,
            fase: item.fase,
            semester: item.semester,
            tahunPelajaran: item.tahunPelajaran,
            enrolledSubjectIds: item.enrolledSubjectIds,
            scores: {},
            finalScores: item.finalScores,
            competencyNotes: item.competencyNotes,
            attendance: item.attendance,
            catatan: item.catatan,
            kokurikuler: item.kokurikuler,
            ekstrakurikuler: item.ekstrakurikuler,
            tanggapanOrangTua: item.tanggapanOrangTua,
          });
          createdCount += 1;
        }
      }

      setStatusMessage(
        `Impor data rapor jadi selesai: ${createdCount} siswa baru ditambahkan, ${updatedCount} siswa diperbarui, ${skippedCount} dilewati.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal menyimpan impor massal rapor jadi.');
    } finally {
      setBatchSaving(false);
    }
  }

  function renderSubjectRows(subjectList: Subject[], emptyHint: string) {
    if (subjectList.length === 0) {
      return (
        <tr>
          <td colSpan={4} className="py-5 px-4 text-center text-xs text-slate-500">
            {emptyHint}
          </td>
        </tr>
      );
    }

    return subjectList.map((subj, idx) => {
      const no = idx + 1;
      const sumatifAvg = calculateSubjectAverage(draft.scores[subj.id]);
      const hasOverride =
        typeof draft.finalScores?.[subj.id] === 'number' &&
        !Number.isNaN(draft.finalScores[subj.id]);
      const effectiveFinal = getFinalSubjectScore(draft, subj.id);
      const belowKkm = effectiveFinal !== null && effectiveFinal < school.kkmDefault;
      const storedCompetency = draft.competencyNotes?.[subj.id] ?? '';
      const isAutoSynced =
        autoSyncCompetency &&
        isAutoCompetencyNote(subj.name, storedCompetency, school.kkmDefault);
      const competencyValue = autoSyncCompetency
        ? resolveCompetencyNote(subj.name, storedCompetency, effectiveFinal, school.kkmDefault)
        : storedCompetency;
      const isManualCustom =
        Boolean(storedCompetency.trim()) &&
        !isAutoCompetencyNote(subj.name, storedCompetency, school.kkmDefault);

      return (
        <tr key={subj.id} className="align-top hover:bg-slate-50/40">
          <td className="py-3 px-3 text-center font-mono-num text-xs text-slate-700 border-r border-slate-200">
            {no}
          </td>
          <td className="py-3 px-4 border-r border-slate-200">
            <p className="font-medium text-slate-900 leading-snug">{subj.name}</p>
            {sumatifAvg !== null && (
              <p className="mt-1 text-[11px] text-slate-500 font-mono-num">
                Rerata Sumatif: {formatScore(sumatifAvg)}
              </p>
            )}
          </td>
          <td className="py-3 px-3 border-r border-slate-200">
            <div className="flex flex-col items-center gap-1">
              <input
                type="number"
                step="0.01"
                min={0}
                max={100}
                value={hasOverride ? draft.finalScores![subj.id] : ''}
                placeholder={sumatifAvg !== null ? String(Math.round(sumatifAvg)) : '0–100'}
                onChange={(e) => handleFinalScoreChange(subj, e.target.value)}
                aria-label={`Nilai Akhir ${subj.name}`}
                className={`w-24 px-2.5 py-1.5 text-center text-sm font-semibold font-mono-num border rounded-md focus:outline-none focus:border-blue-700 ${
                  belowKkm
                    ? 'text-red-700 border-red-200 bg-red-50/40'
                    : 'text-slate-900 border-slate-200 bg-white'
                }`}
              />
              <span className="text-[11px] text-slate-500 font-mono-num">
                {effectiveFinal !== null ? `Nilai: ${formatFinalScore(effectiveFinal)}` : 'Kosong'}
              </span>
            </div>
          </td>
          <td className="py-3 px-4">
            <div className="space-y-1.5">
              <textarea
                rows={3}
                maxLength={1000}
                value={competencyValue}
                onChange={(e) => handleCompetencyChange(subj.id, e.target.value)}
                placeholder={`Masukkan Nilai Akhir untuk mengisi Capaian Kompetensi ${subj.name} secara otomatis, atau ketik langsung...`}
                className="w-full px-3 py-2 text-xs leading-relaxed text-slate-900 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  {isManualCustom ? (
                    <>
                      Diedit manual · <span className="font-mono-num">{competencyValue.length}/1000</span>
                    </>
                  ) : isAutoSynced && effectiveFinal !== null ? (
                    <>
                      Otomatis dari nilai{' '}
                      <strong className="font-mono-num text-slate-700">
                        {formatFinalScore(effectiveFinal)}
                      </strong>{' '}
                      · {getCompetencyLevelLabel(effectiveFinal, school.kkmDefault)} ·{' '}
                      <span className="font-mono-num">{competencyValue.length}/1000</span>
                    </>
                  ) : (
                    <>
                      Menunggu input nilai · <span className="font-mono-num">{competencyValue.length}/1000</span>
                    </>
                  )}
                </span>
                {(isManualCustom || effectiveFinal === null || !autoSyncCompetency) && (
                  <button
                    type="button"
                    onClick={() =>
                      handleCompetencyChange(
                        subj.id,
                        suggestCompetencyNote(subj.name, effectiveFinal, school.kkmDefault, true)
                      )
                    }
                    className="inline-flex items-center gap-1 text-blue-800 hover:underline font-medium whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    {effectiveFinal !== null ? 'Isi Otomatis dari Nilai' : 'Buat Templat Capaian'}
                  </button>
                )}
              </div>
            </div>
          </td>
        </tr>
      );
    });
  }

  const ekskulRows = draft.ekstrakurikuler ?? [];

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Top Mode Bar */}
      {(!lockIdentityFields || errorMessage || statusMessage || ((onUpdateSubjects || onSaveSubjectsNow) && !hasWajibPilihanStructure)) && (
        <div className="no-print bg-white border border-slate-200 rounded-lg p-4 space-y-4">
          {(!lockIdentityFields || ((onUpdateSubjects || onSaveSubjectsNow) && !hasWajibPilihanStructure)) && (
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              {!lockIdentityFields ? (
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-md self-start">
                  <button
                    type="button"
                    onClick={() => setInputMode('single')}
                    className={`px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                      inputMode === 'single'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Input per Siswa (Format 3 Halaman)
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('batch')}
                    className={`px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                      inputMode === 'batch'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Impor Massal Excel / Tempel Data Jadi
                  </button>
                </div>
              ) : (
                <div />
              )}

          {(onUpdateSubjects || onSaveSubjectsNow) && !hasWajibPilihanStructure && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleApplyFaseFPreset()}
                disabled={savingSubjectsGroup !== null}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Terapkan Mapel Wajib (1–9) &amp; Pilihan (1–5)
              </button>
            </div>
          )}
            </div>
          )}

          {errorMessage && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
              {errorMessage}
            </div>
          )}
          {statusMessage && (
            <div className="flex items-center gap-2 p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>
      )}

      {inputMode === 'single' ? (
        <>
          {/* Target Selector & Action Strip */}
          <div className="no-print bg-white border border-slate-200 rounded-lg p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {!forceExistingMode && !lockIdentityFields ? (
                <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-md gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleSwitchTarget('new')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      entryTarget === 'new'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Siswa &amp; Rapor Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchTarget('existing')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      entryTarget === 'existing'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Perbarui Siswa Ada
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchTarget('kelas_x')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      entryTarget === 'kelas_x'
                        ? 'bg-white text-blue-900 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Format Kelas X (2 Hal)
                  </button>
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-md text-xs font-semibold text-slate-800">
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="truncate">
                    {draft.name || lockedDefaultName || 'Data Akun Personal'}
                  </span>
                </div>
              )}

              {entryTarget === 'existing' && (!lockIdentityFields || students.length > 1) && (
                <>
                  {!lockIdentityFields && (
                    <select
                      value={selectedClass}
                      onChange={(e) => onSelectClass(e.target.value)}
                      aria-label="Filter Kelas"
                      className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    >
                      <option value="ALL">Semua Kelas ({students.length})</option>
                      {availableClasses.map((cls) => (
                        <option key={cls} value={cls}>
                          Kelas {cls}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={selectedExistingId}
                    onChange={(e) => setSelectedExistingId(e.target.value)}
                    aria-label="Pilih Siswa"
                    className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[220px]"
                  >
                    {(classStudents.length > 0 ? classStudents : students).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.kelas} · {s.nis})
                      </option>
                    ))}
                  </select>
                </>
              )}

              {entryTarget !== 'kelas_x' && (
                <div className="flex items-center gap-3 text-xs text-slate-500 pl-1">
                  <span>
                    Rata-rata:{' '}
                    <strong className="font-mono-num text-slate-900">
                      {formatScore(summaryStats.average)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Mapel Terisi:{' '}
                    <strong className="font-mono-num text-slate-900">
                      {summaryStats.completedCount}/{summaryStats.totalSubjects}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Format Cetak:{' '}
                    <strong className="font-mono-num text-slate-900">
                      {summaryStats.pageCount} Halaman
                    </strong>
                  </span>
                </div>
              )}
            </div>

            {entryTarget !== 'kelas_x' && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAutoFillAllDescriptions}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                  Lengkapi Capaian &amp; Deskripsi
                </button>

                {entryTarget === 'new' && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft(createBlankStudentDraft(school, subjects, defaultKelas))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Kosongkan Form
                  </button>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveCurrentForm(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Menyimpan...' : 'Simpan Data Rapor Jadi'}
                </button>

                {onPrintFinalReport && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveCurrentForm(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {printActionLabel || `Simpan & Cetak ${summaryStats.pageCount} Halaman`}
                  </button>
                )}
              </div>
            )}
          </div>

          {entryTarget === 'kelas_x' ? (
            <KelasXFormatPanel
              students={students}
              subjects={subjects}
              school={effectiveSchoolConfig}
              selectedClass={selectedClass}
              availableClasses={availableClasses}
              waliKelasAccounts={waliKelasAccounts}
              selectedExistingId={selectedExistingId}
              onSelectClass={onSelectClass}
              onSelectExistingId={setSelectedExistingId}
              onCreateStudentReport={onCreateStudentReport}
              onSaveExistingStudent={onSaveExistingStudent}
              onUpdateKotaTanggal={handleSaveKotaTanggal}
              onStatus={setStatusMessage}
              onError={setErrorMessage}
            />
          ) : (
            <>
          {/* HALAMAN 1: Identitas + LAPORAN HASIL BELAJAR + Mata Pelajaran Wajib */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2 bg-slate-50/70">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Halaman 1 — LAPORAN HASIL BELAJAR &amp; Mata Pelajaran Wajib
                </h2>
                <p className="text-xs text-slate-500">
                  Identitas murid 2 kolom dan daftar Mata Pelajaran Wajib sesuai format lembar 1.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={autoSyncCompetency}
                  onChange={(e) => setAutoSyncCompetency(e.target.checked)}
                  className="accent-blue-800 rounded"
                />
                Otomatis isi Capaian Kompetensi sesuai nilai
              </label>
            </div>

            {/* 2-Column Identity Header (Exact Match to Image Header) */}
            <div className="p-5 border-b border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div className="grid grid-cols-[120px_1fr] items-center gap-2">
                  <label className="text-xs font-medium text-slate-600 inline-flex items-center gap-1">
                    Nama Murid *
                    {lockIdentityFields && (
                      <Lock className="w-3 h-3 text-slate-400 shrink-0" aria-label="Dikunci" />
                    )}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={draft.name}
                    readOnly={lockIdentityFields}
                    disabled={lockIdentityFields}
                    placeholder="Contoh: FLOREAN FEBIOLA ARISANDI"
                    onChange={(e) => {
                      if (lockIdentityFields) return;
                      setDraft((prev) => ({ ...prev, name: e.target.value.toUpperCase() }));
                    }}
                    className={`px-3 py-1.5 text-sm font-medium uppercase border rounded-md ${
                      lockIdentityFields
                        ? 'bg-slate-100 border-slate-200 text-slate-700 cursor-not-allowed'
                        : 'border-slate-200 focus:outline-none focus:border-blue-700'
                    }`}
                  />
                </div>
                <div className="grid grid-cols-[120px_1fr] items-center gap-2">
                  <label className="text-xs font-medium text-slate-600 inline-flex items-center gap-1">
                    NIS / NISN
                    {lockIdentityFields && (
                      <Lock className="w-3 h-3 text-slate-400 shrink-0" aria-label="Dikunci" />
                    )}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      maxLength={30}
                      value={draft.nis}
                      readOnly={lockIdentityFields}
                      disabled={lockIdentityFields}
                      placeholder="NIS (mis. 13154)"
                      onChange={(e) => {
                        if (lockIdentityFields) return;
                        setDraft((prev) => ({ ...prev, nis: e.target.value }));
                      }}
                      className={`px-3 py-1.5 text-sm font-mono-num border rounded-md ${
                        lockIdentityFields
                          ? 'bg-slate-100 border-slate-200 text-slate-700 cursor-not-allowed'
                          : 'border-slate-200 focus:outline-none focus:border-blue-700'
                      }`}
                    />
                    <input
                      type="text"
                      maxLength={30}
                      value={draft.nisn}
                      readOnly={lockIdentityFields}
                      disabled={lockIdentityFields}
                      placeholder="NISN (mis. 0097890979)"
                      onChange={(e) => {
                        if (lockIdentityFields) return;
                        setDraft((prev) => ({ ...prev, nisn: e.target.value }));
                      }}
                      className={`px-3 py-1.5 text-sm font-mono-num border rounded-md ${
                        lockIdentityFields
                          ? 'bg-slate-100 border-slate-200 text-slate-700 cursor-not-allowed'
                          : 'border-slate-200 focus:outline-none focus:border-blue-700'
                      }`}
                    />
                  </div>
                </div>
                {lockIdentityFields && (
                  <p className="text-[11px] text-slate-500 pl-[128px]">
                    Nama, NIS, dan NISN dikunci otomatis sesuai data akun.
                  </p>
                )}
                <div className="grid grid-cols-[120px_1fr] items-center gap-2">
                  <label className="text-xs font-medium text-slate-600">Sekolah</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={draft.namaSekolah ?? ''}
                    placeholder={school.namaSekolah}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        namaSekolah: e.target.value ? e.target.value.toUpperCase() : undefined,
                      }))
                    }
                    className="px-3 py-1.5 text-sm uppercase border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div className="grid grid-cols-[120px_1fr] items-center gap-2">
                  <label className="text-xs font-medium text-slate-600">Alamat</label>
                  <input
                    type="text"
                    maxLength={200}
                    value={draft.alamatSekolah ?? ''}
                    placeholder={school.alamatSekolah}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        alamatSekolah: e.target.value ? e.target.value.toUpperCase() : undefined,
                      }))
                    }
                    className="px-3 py-1.5 text-sm uppercase border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-[120px_1fr] items-center gap-2">
                  <label className="text-xs font-medium text-slate-600">Kelas</label>
                  <input
                    type="text"
                    maxLength={30}
                    list="final-report-class-options"
                    value={draft.kelas}
                    placeholder="Contoh: XI-5"
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, kelas: e.target.value }))
                    }
                    className="px-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                  <datalist id="final-report-class-options">
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls} />
                    ))}
                  </datalist>
                </div>
                <div className="grid grid-cols-[120px_1fr] items-center gap-2">
                  <label className="text-xs font-medium text-slate-600">Fase</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={draft.fase ?? ''}
                    placeholder={school.fase || 'F'}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, fase: e.target.value || undefined }))
                    }
                    className="px-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div className="grid grid-cols-[120px_1fr] items-center gap-2">
                  <label className="text-xs font-medium text-slate-600">Semester</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={draft.semester ?? ''}
                    placeholder={school.semester || '1'}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, semester: e.target.value || undefined }))
                    }
                    className="px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div className="grid grid-cols-[120px_1fr] items-center gap-2">
                  <label className="text-xs font-medium text-slate-600">Tahun Ajaran</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={draft.tahunPelajaran ?? ''}
                    placeholder={school.tahunPelajaran || '2025/2026'}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        tahunPelajaran: e.target.value || undefined,
                      }))
                    }
                    className="px-3 py-1.5 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>
            </div>

            {/* Table: Mata Pelajaran Wajib */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="py-2.5 px-3 w-12 text-center border-r border-slate-200">No</th>
                    <th className="py-2.5 px-4 w-[240px] border-r border-slate-200">
                      Mata Pelajaran Wajib
                    </th>
                    <th className="py-2.5 px-3 w-[150px] text-center border-r border-slate-200">
                      Nilai Akhir
                    </th>
                    <th className="py-2.5 px-4 min-w-[340px]">Capaian Kompetensi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {renderSubjectRows(
                    visibleWajibSubjects,
                    onUpdateSubjects
                      ? 'Belum ada Mata Pelajaran Wajib. Klik "Terapkan Mapel Wajib & Pilihan" di atas atau tambahkan mapel di bawah.'
                      : 'Belum ada Mata Pelajaran Wajib yang terdaftar. Hubungi Admin sekolah untuk mengatur daftar mata pelajaran.'
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {onUpdateSubjects || onSaveSubjectsNow ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      maxLength={100}
                      value={newWajibName}
                      onChange={(e) => setNewWajibName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddQuickSubject(
                            WAJIB_SUBJECT_GROUP,
                            newWajibName,
                            () => setNewWajibName(''),
                            'wajib'
                          );
                        }
                      }}
                      placeholder="Tambah Mata Pelajaran Wajib baru..."
                      className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-700 min-w-[230px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleAddQuickSubject(
                          WAJIB_SUBJECT_GROUP,
                          newWajibName,
                          () => setNewWajibName(''),
                          'wajib'
                        )
                      }
                      disabled={savingSubjectsGroup !== null}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-800 bg-white border border-blue-200 rounded-md hover:bg-blue-50 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah Mapel Wajib
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveSubjectsGroup('wajib')}
                      disabled={savingSubjectsGroup !== null}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                        subjectsDirtyGroup.wajib
                          ? 'bg-blue-800 hover:bg-blue-900 ring-2 ring-blue-300'
                          : 'bg-blue-800 hover:bg-blue-900'
                      }`}
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingSubjectsGroup === 'wajib' ? 'Menyimpan...' : 'Simpan'}
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-slate-500">
                    Daftar Mata Pelajaran Wajib diatur oleh Admin Sekolah
                  </span>
                )}
                <span className="text-xs text-slate-500 font-mono-num">
                  KKTP Sekolah: {school.kkmDefault}
                </span>
              </div>
              {subjectFeedback?.group === 'wajib' && (
                <p
                  className={`text-xs font-medium ${
                    subjectFeedback.type === 'error' ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {subjectFeedback.message}
                </p>
              )}
            </div>
          </div>

          {/* HALAMAN 2: Mata Pelajaran Pilihan & Kokurikuler */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Halaman 2 — Mata Pelajaran Pilihan &amp; Kokurikuler
                </h2>
                <p className="text-xs text-slate-500">
                  Nomor urut Mata Pelajaran Pilihan dimulai ulang dari angka 1, diikuti kotak Kokurikuler.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPilihanSelector((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <ListChecks className="w-3.5 h-3.5 text-blue-800" />
                {showPilihanSelector
                  ? 'Tutup Filter Mapel'
                  : `Pilih Mapel Siswa (${visibleAllSubjects.length}/${subjects.length})`}
              </button>
            </div>

            {showPilihanSelector && (
              <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-2">
                <p className="text-xs font-semibold text-slate-800">
                  Centang mata pelajaran yang diikuti siswa pada rapor ini:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {subjects.map((subj) => (
                    <label
                      key={subj.id}
                      className="flex items-center gap-2 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded cursor-pointer hover:border-blue-300"
                    >
                      <input
                        type="checkbox"
                        checked={enrolledSet.has(subj.id)}
                        onChange={() => handleToggleSubjectEnrolled(subj.id)}
                        className="accent-blue-800"
                      />
                      <span className="truncate text-slate-800">{subj.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="py-2.5 px-3 w-12 text-center border-r border-slate-200">No</th>
                    <th className="py-2.5 px-4 w-[240px] border-r border-slate-200">
                      Mata Pelajaran Pilihan
                    </th>
                    <th className="py-2.5 px-3 w-[150px] text-center border-r border-slate-200">
                      Nilai Akhir
                    </th>
                    <th className="py-2.5 px-4 min-w-[340px]">Capaian Kompetensi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {renderSubjectRows(
                    visiblePilihanSubjects,
                    onUpdateSubjects
                      ? 'Belum ada Mata Pelajaran Pilihan. Klik "Terapkan Mapel Wajib & Pilihan" atau tambah di bawah.'
                      : 'Belum ada Mata Pelajaran Pilihan yang terdaftar untuk siswa ini.'
                  )}
                </tbody>
              </table>
            </div>

            {(onUpdateSubjects || onSaveSubjectsNow) && (
              <div className="px-5 py-3 bg-slate-50 border-t border-b border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    maxLength={100}
                    value={newPilihanName}
                    onChange={(e) => setNewPilihanName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddQuickSubject(
                          PILIHAN_SUBJECT_GROUP,
                          newPilihanName,
                          () => setNewPilihanName(''),
                          'pilihan'
                        );
                      }
                    }}
                    placeholder="Tambah Mata Pelajaran Pilihan baru..."
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-700 min-w-[230px]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleAddQuickSubject(
                        PILIHAN_SUBJECT_GROUP,
                        newPilihanName,
                        () => setNewPilihanName(''),
                        'pilihan'
                      )
                    }
                    disabled={savingSubjectsGroup !== null}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-800 bg-white border border-blue-200 rounded-md hover:bg-blue-50 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Mapel Pilihan
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveSubjectsGroup('pilihan')}
                    disabled={savingSubjectsGroup !== null}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      subjectsDirtyGroup.pilihan
                        ? 'bg-blue-800 hover:bg-blue-900 ring-2 ring-blue-300'
                        : 'bg-blue-800 hover:bg-blue-900'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingSubjectsGroup === 'pilihan' ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
                {subjectFeedback?.group === 'pilihan' && (
                  <p
                    className={`text-xs font-medium ${
                      subjectFeedback.type === 'error' ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {subjectFeedback.message}
                  </p>
                )}
              </div>
            )}

            {/* Kokurikuler */}
            <div className="p-5 space-y-3">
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                  Isi Templat Kokurikuler
                </button>
              </div>
              <textarea
                rows={4}
                maxLength={1500}
                value={draft.kokurikuler ?? ''}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, kokurikuler: e.target.value }))
                }
                placeholder="Pada semester ini, ananda menunjukkan capaian yang sangat baik dalam penguatan profil lulusan..."
                className="w-full px-3 py-2 text-sm leading-relaxed border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
              />
              <p className="text-[11px] font-mono-num text-slate-500">
                {(draft.kokurikuler ?? '').length}/1500 karakter
              </p>
            </div>
          </div>

          {/* HALAMAN 3: Ekstrakurikuler, Ketidakhadiran, Catatan Wali Kelas, Tanggapan & Penandatangan */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Halaman 3 — Ekstrakurikuler, Ketidakhadiran, Catatan &amp; Tanggapan Orang Tua
                </h2>
                <p className="text-xs text-slate-500">
                  Struktur halaman penutup sesuai gambar lembar 3 (termasuk kolom tanda tangan).
                </p>
              </div>
              <button
                type="button"
                disabled={ekskulRows.length >= 10}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    ekstrakurikuler: [
                      ...(prev.ekstrakurikuler ?? []),
                      { name: '', description: '' },
                    ],
                  }))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-white border border-blue-200 rounded-md hover:bg-blue-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Ekstrakurikuler
              </button>
            </div>

            {/* Ekstrakurikuler */}
            <div className="overflow-x-auto border-b border-slate-200">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="py-2.5 px-3 w-12 text-center border-r border-slate-200">No</th>
                    <th className="py-2.5 px-4 w-[280px] border-r border-slate-200">
                      Ekstrakurikuler
                    </th>
                    <th className="py-2.5 px-4">Keterangan</th>
                    <th className="py-2.5 px-3 w-14 text-center">Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {ekskulRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-4 px-4 text-center text-xs text-slate-500">
                        Belum ada data ekstrakurikuler (saat dicetak tetap tampil 2 baris kosong
                        rapi seperti format resmi).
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
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                ekstrakurikuler: (prev.ekstrakurikuler ?? []).map((r, i) =>
                                  i === idx ? { ...r, name: e.target.value } : r
                                ),
                              }))
                            }
                            placeholder="Contoh: Pramuka / Paskibra"
                            className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                          />
                        </td>
                        <td className="py-2.5 px-3">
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
                            placeholder="Keterangan capaian ekstrakurikuler..."
                            className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                ekstrakurikuler: (prev.ekstrakurikuler ?? []).filter(
                                  (_, i) => i !== idx
                                ),
                              }))
                            }
                            title="Hapus baris"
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

            {/* Side-by-side Ketidakhadiran & Catatan Wali Kelas */}
            <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-6 border-b border-slate-200">
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Ketidakhadiran</h3>
                <div className="space-y-2.5">
                  <div className="grid grid-cols-[130px_1fr_auto] items-center gap-2">
                    <label className="text-xs font-medium text-slate-700">Sakit</label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={draft.attendance.sakit}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          attendance: {
                            ...prev.attendance,
                            sakit: Math.max(
                              0,
                              Math.min(365, Math.floor(Number(e.target.value) || 0))
                            ),
                          },
                        }))
                      }
                      className="px-2.5 py-1.5 text-sm font-mono-num text-right border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    />
                    <span className="text-xs text-slate-500">hari</span>
                  </div>
                  <div className="grid grid-cols-[130px_1fr_auto] items-center gap-2">
                    <label className="text-xs font-medium text-slate-700">Izin</label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={draft.attendance.izin}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          attendance: {
                            ...prev.attendance,
                            izin: Math.max(
                              0,
                              Math.min(365, Math.floor(Number(e.target.value) || 0))
                            ),
                          },
                        }))
                      }
                      className="px-2.5 py-1.5 text-sm font-mono-num text-right border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    />
                    <span className="text-xs text-slate-500">hari</span>
                  </div>
                  <div className="grid grid-cols-[130px_1fr_auto] items-center gap-2">
                    <label className="text-xs font-medium text-slate-700">Tanpa Keterangan</label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={draft.attendance.tanpaKeterangan}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          attendance: {
                            ...prev.attendance,
                            tanpaKeterangan: Math.max(
                              0,
                              Math.min(365, Math.floor(Number(e.target.value) || 0))
                            ),
                          },
                        }))
                      }
                      className="px-2.5 py-1.5 text-sm font-mono-num text-right border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    />
                    <span className="text-xs text-slate-500">hari</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-2 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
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
                        catatan: suggestWaliKelasNote(summaryStats.average, totalAbs),
                      }));
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                    Buat Saran Catatan
                  </button>
                </div>
                <textarea
                  rows={4}
                  maxLength={500}
                  value={draft.catatan}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, catatan: e.target.value }))
                  }
                  placeholder="Contoh: Keep learning... keep trying... keep humble. Success is yours."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-white"
                />
                <p className="text-[11px] font-mono-num text-slate-500">
                  {draft.catatan.length}/500 karakter
                </p>
              </div>
            </div>

            {/* Tanggapan Orang Tua & Bottom Save Bar */}
            <div className="p-5 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Tanggapan Orang Tua/Wali Murid
                  </h3>
                  <span className="text-[11px] font-mono-num text-slate-500">
                    {(draft.tanggapanOrangTua ?? '').length}/500 karakter
                  </span>
                </div>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={draft.tanggapanOrangTua ?? ''}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, tanggapanOrangTua: e.target.value }))
                  }
                  placeholder="Opsional — kosongkan jika kolom tanggapan diisi secara manual setelah rapor dicetak."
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
                    disabled={saving}
                    onClick={() => void saveCurrentForm(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {saving ? 'Menyimpan...' : 'Simpan Data Rapor Jadi'}
                  </button>
                  {onPrintFinalReport && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void saveCurrentForm(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      {printActionLabel || `Simpan & Cetak ${summaryStats.pageCount} Halaman`}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
            </>
          )}
        </>
      ) : (
        /* Mode B: Batch Excel / Paste Import for Finalized Report Cards */
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Impor Massal Data Rapor Jadi (Excel / Tempel Tabel)
              </h2>
              <p className="text-xs text-slate-500">
                Unduh templat Excel yang sudah memuat identitas murid, seluruh kolom mata pelajaran
                aktif, kokurikuler, ekstrakurikuler, absensi, dan catatan, lalu unggah kembali atau
                tempel langsung. Capaian Kompetensi otomatis dibuatkan sesuai nilai!
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleDownloadBatchTemplate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-blue-800" />
                Unduh Templat Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Unggah File (.xlsx / .csv)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv,.tsv,.txt"
                onChange={(e) => void handleBatchFileUpload(e)}
                className="hidden"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 text-xs">
              <span className="font-medium text-slate-700">Jika siswa sudah ada:</span>
              <select
                value={batchDuplicateMode}
                onChange={(e) =>
                  setBatchDuplicateMode(e.target.value as 'update' | 'skip' | 'add')
                }
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-700"
              >
                <option value="update">Perbarui nilai &amp; data rapor siswa</option>
                <option value="skip">Lewati siswa yang sudah ada</option>
                <option value="add">Tambahkan sebagai entri baru</option>
              </select>
            </div>
            {batchFileName && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                File aktif: <strong>{batchFileName}</strong>
              </span>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Tempel Data Tabel dari Excel / Google Sheets (baris 1 wajib berisi nama kolom):
            </label>
            <textarea
              rows={7}
              value={batchText}
              onChange={(e) => {
                setBatchManualRows(null);
                setBatchFileName(null);
                setBatchText(e.target.value);
              }}
              placeholder={`Nama Murid\tNIS\tNISN\tKelas\tPendidikan Agama Islam dan Budi Pekerti\tPendidikan Pancasila\t...\nFLOREAN FEBIOLA ARISANDI\t13154\t0097890979\tXI-5\t81\t88\t...`}
              className="w-full px-3 py-2 text-xs font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 bg-slate-50/40"
            />
          </div>

          {parsedBatchPreview.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-semibold text-slate-900">
                  Pratinjau Data Terbaca ({parsedBatchPreview.length} siswa)
                </p>
                <button
                  type="button"
                  disabled={batchSaving}
                  onClick={() => void handleBatchSaveAll()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  {batchSaving
                    ? 'Menyimpan...'
                    : `Simpan ${parsedBatchPreview.length} Data Rapor Jadi`}
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                      <th className="py-2 px-3 w-10 text-center">No</th>
                      <th className="py-2 px-3">Nama Murid</th>
                      <th className="py-2 px-3">NIS / NISN</th>
                      <th className="py-2 px-3">Kelas</th>
                      <th className="py-2 px-3 text-right">Mapel Terisi</th>
                      <th className="py-2 px-3 text-right">S/I/A</th>
                      <th className="py-2 px-3">Kokurikuler</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedBatchPreview.map((row, i) => (
                      <tr key={i} className="hover:bg-slate-50/50">
                        <td className="py-2 px-3 text-center font-mono-num text-slate-500">
                          {i + 1}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-900">{row.name}</td>
                        <td className="py-2 px-3 font-mono-num text-slate-600">
                          {row.nis} / {row.nisn || '-'}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{row.kelas}</td>
                        <td className="py-2 px-3 text-right font-mono-num font-semibold text-blue-900">
                          {Object.keys(row.finalScores).length} mapel
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num text-slate-600">
                          {row.attendance.sakit}/{row.attendance.izin}/{row.attendance.tanpaKeterangan}
                        </td>
                        <td className="py-2 px-3 text-slate-600 max-w-[220px] truncate">
                          {row.kokurikuler || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
