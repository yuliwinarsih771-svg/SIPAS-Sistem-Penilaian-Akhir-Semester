import { SchoolConfig, Student, Subject } from '../types/sas';
import { formatFinalScore, getFinalSubjectScore } from './calculations';
import { normalizeSemesterKey, normalizeTahunPelajaran } from './semesterFilter';

export type K13GroupKey = 'A' | 'B' | 'C';

export interface K13SkillItem {
  id: string;
  group: K13GroupKey;
  name: string;
  score?: number;
  predicate?: string;
  description: string;
}

export interface K13EkskulItem {
  name: string;
  predicate: string;
  description: string;
}

export interface K13PrestasiItem {
  jenis: string;
  description: string;
}

export interface K13Intervals {
  kkm: number;
  dMax: number; // Nilai < cMin
  cMin: number;
  bMin: number;
  aMin: number;
}

export interface K13ReportMeta {
  kkm: number;
  cMin?: number;
  intervalStep?: number;
  skills: K13SkillItem[];
  ekskul: K13EkskulItem[];
  prestasi: K13PrestasiItem[];
  sakit: number;
  izin: number;
  tanpaKeterangan: number;
  catatanWali: string;
  tanggapanOrangTua: string;
  kenaikanKelas?: string;
  kotaTanggal?: string;
  updatedAt?: string;
}

export const K13_KENAIKAN_PRESETS = [
  'NAIK KE KELAS XI ( SEBELAS )',
  'NAIK KE KELAS XII ( DUA BELAS )',
  'LULUS',
  'TINGGAL DI KELAS X ( SEPULUH )',
  'TINGGAL DI KELAS XI ( SEBELAS )',
] as const;

export function isK13SemesterDua(raw?: string | null): boolean {
  return normalizeSemesterKey(raw) === '2';
}

export function getDefaultK13KenaikanKelas(kelas?: string | null): string {
  const normalized = String(kelas ?? '').trim().toUpperCase();
  if (/^XII(\b|[-_\s])/.test(normalized) || normalized === '12') {
    return 'LULUS';
  }
  if (/^XI(\b|[-_\s])/.test(normalized) || normalized === '11') {
    return 'NAIK KE KELAS XII ( DUA BELAS )';
  }
  return 'NAIK KE KELAS XI ( SEBELAS )';
}

export const K13_GROUP_LABELS: Record<K13GroupKey, string> = {
  A: 'Kelompok A',
  B: 'Kelompok B',
  C: 'Kelompok C',
};

export const K13_PREDICATE_OPTIONS = ['', 'A', 'B', 'C', 'D'] as const;

export const K13_EKSKUL_PREDICATE_OPTIONS = [
  '',
  'Sangat Baik',
  'Baik',
  'Cukup',
  'Kurang',
] as const;

const STORAGE_KEY = 'raporsas_erapor_k13_meta_v1';

export const DEFAULT_K13_SUBJECT_TEMPLATES: ReadonlyArray<{
  group: K13GroupKey;
  name: string;
}> = [
  // Kelompok A
  { group: 'A', name: 'Pendidikan Agama Islam dan Budi Pekerti' },
  { group: 'A', name: 'Pendidikan Pancasila dan Kewarganegaraan' },
  { group: 'A', name: 'Bahasa Indonesia' },
  { group: 'A', name: 'Bahasa Inggris' },
  { group: 'A', name: 'Matematika (Umum)' },
  { group: 'A', name: 'Sejarah Indonesia' },
  // Kelompok B
  { group: 'B', name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan' },
  { group: 'B', name: 'Prakarya dan Kewirausahaan' },
  { group: 'B', name: 'Muatan Lokal Bahasa Daerah' },
  { group: 'B', name: 'Seni Budaya' },
  // Kelompok C
  { group: 'C', name: 'Sosiologi' },
  { group: 'C', name: 'Ekonomi' },
  { group: 'C', name: 'Geografi' },
  { group: 'C', name: 'Sejarah' },
  { group: 'C', name: 'Bahasa dan Sastra Inggris' },
];

export function formatSemesterK13Label(raw?: string | null): string {
  const cleaned = String(raw ?? '').trim();
  const key = normalizeSemesterKey(cleaned);
  if (key === '1') return '1 (Satu)';
  if (key === '2') return '2 (Dua)';
  return cleaned || '1 (Satu)';
}

export function computeK13Intervals(
  kkmInput: number,
  customCMin?: number,
  customStep?: number
): K13Intervals {
  const kkm = Math.max(0, Math.min(100, Math.round(Number(kkmInput) || 70)));

  // Matches uploaded eRapor SMA KKM=70 reference table: D < 72, C 72..80, B 81..89, A >= 90
  const defaultCMin = kkm === 70 ? 72 : kkm;
  const defaultStep = kkm === 70 ? 9 : Math.max(1, Math.round((100 - defaultCMin) / 3));

  const cMin =
    typeof customCMin === 'number' && Number.isFinite(customCMin) && customCMin > 0 && customCMin < 98
      ? Math.round(customCMin)
      : defaultCMin;

  const step =
    typeof customStep === 'number' && Number.isFinite(customStep) && customStep >= 1 && customStep <= 30
      ? Math.round(customStep)
      : defaultStep;

  const bMin = Math.min(99, cMin + step);
  const aMin = Math.min(100, bMin + step);

  return {
    kkm,
    dMax: cMin,
    cMin,
    bMin,
    aMin,
  };
}

export function getK13Predicate(score: number | undefined, intervals: K13Intervals): string {
  if (typeof score !== 'number' || !Number.isFinite(score)) return '';
  if (score >= intervals.aMin) return 'A';
  if (score >= intervals.bMin) return 'B';
  if (score >= intervals.cMin) return 'C';
  return 'D';
}

export function suggestK13Description(
  subjectName: string,
  score: number | undefined,
  intervals: K13Intervals
): string {
  if (typeof score !== 'number' || !Number.isFinite(score)) return '';
  const pred = getK13Predicate(score, intervals);
  const cleanName = subjectName.trim() || 'mata pelajaran ini';
  if (pred === 'A') {
    return `Memiliki penguasaan keterampilan sangat baik, terutama dalam menerapkan dan mempresentasikan materi ${cleanName}.`;
  }
  if (pred === 'B') {
    return `Memiliki penguasaan keterampilan baik, terutama dalam mempraktikkan dan menyelesaikan tugas ${cleanName}.`;
  }
  if (pred === 'C') {
    return `Memiliki penguasaan keterampilan cukup baik, terutama dalam memahami dan menyusun tugas dasar ${cleanName}.`;
  }
  return `Memiliki penguasaan sebagian keterampilan, terutama dalam mengikuti latihan praktik ${cleanName}.`;
}

function makeMetaStorageKey(
  studentId: string,
  semester?: string | null,
  tahunPelajaran?: string | null
): string {
  const sid = String(studentId || 'draft').trim();
  const sem = normalizeSemesterKey(semester) || '1';
  const yr = normalizeTahunPelajaran(tahunPelajaran) || 'default';
  return `${sid}__${sem}__${yr}`;
}

function readAllK13Meta(): Record<string, K13ReportMeta> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, K13ReportMeta>;
  } catch {
    return {};
  }
}

function writeAllK13Meta(map: Record<string, K13ReportMeta>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function matchSubjectScoreForTemplate(
  templateName: string,
  student: Student | undefined,
  subjects: Subject[]
): number | undefined {
  if (!student || subjects.length === 0) return undefined;
  const target = templateName
    .toLowerCase()
    .replace(/\(umum\)/g, '')
    .replace(/dan budi pekerti/g, '')
    .replace(/dan kewarganegaraan/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  let matched: Subject | undefined;
  for (const subj of subjects) {
    const subNorm = subj.name
      .toLowerCase()
      .replace(/\(umum\)/g, '')
      .replace(/dan budi pekerti/g, '')
      .replace(/dan kewarganegaraan/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (!subNorm) continue;
    if (subNorm === target) {
      matched = subj;
      break;
    }
    if (
      target.length >= 5 &&
      subNorm.length >= 5 &&
      (subNorm.includes(target) || target.includes(subNorm))
    ) {
      if (!matched) matched = subj;
    }
  }
  if (!matched) return undefined;
  const finalScore = getFinalSubjectScore(student, matched.id);
  if (finalScore === null || !Number.isFinite(finalScore)) return undefined;
  return Math.round(finalScore);
}

export function createDefaultK13Meta(
  student?: Student,
  school?: SchoolConfig,
  subjects: Subject[] = []
): K13ReportMeta {
  const rawKkm = Number(school?.kkmDefault);
  const kkm = Number.isFinite(rawKkm) && rawKkm > 0 && rawKkm <= 100 ? rawKkm : 70;
  const intervals = computeK13Intervals(kkm);

  const skills: K13SkillItem[] = DEFAULT_K13_SUBJECT_TEMPLATES.map((tpl, idx) => {
    const score = matchSubjectScoreForTemplate(tpl.name, student, subjects);
    const pred = getK13Predicate(score, intervals);
    return {
      id: `k13_sub_${idx + 1}`,
      group: tpl.group,
      name: tpl.name,
      ...(typeof score === 'number' ? { score } : {}),
      predicate: pred,
      description: typeof score === 'number' ? suggestK13Description(tpl.name, score, intervals) : '',
    };
  });

  const ekskul: K13EkskulItem[] =
    student?.ekstrakurikuler && student.ekstrakurikuler.length > 0
      ? student.ekstrakurikuler.map((e) => ({
          name: e.name ?? '',
          predicate: '',
          description: e.description ?? '',
        }))
      : [
          { name: '', predicate: '', description: '' },
          { name: '', predicate: '', description: '' },
        ];

  return {
    kkm,
    cMin: intervals.cMin,
    intervalStep: intervals.bMin - intervals.cMin,
    skills,
    ekskul,
    prestasi: [
      { jenis: '', description: '' },
      { jenis: '', description: '' },
    ],
    sakit: student?.attendance?.sakit ?? 0,
    izin: student?.attendance?.izin ?? 0,
    tanpaKeterangan: student?.attendance?.tanpaKeterangan ?? 0,
    catatanWali: student?.catatan ?? '',
    tanggapanOrangTua: student?.tanggapanOrangTua ?? '',
    kenaikanKelas: getDefaultK13KenaikanKelas(student?.kelas || school?.kelas),
    kotaTanggal: school?.kotaTanggal ?? '',
  };
}

export function loadK13ReportMeta(
  student: Student | undefined,
  school: SchoolConfig,
  subjects: Subject[] = []
): K13ReportMeta {
  const defaults = createDefaultK13Meta(student, school, subjects);
  if (!student?.id) return defaults;

  const key = makeMetaStorageKey(
    student.id,
    student.semester || school.semester,
    student.tahunPelajaran || school.tahunPelajaran
  );
  const all = readAllK13Meta();
  const saved = all[key];
  if (!saved) return defaults;

  const kkm =
    typeof saved.kkm === 'number' && Number.isFinite(saved.kkm) ? saved.kkm : defaults.kkm;
  const intervals = computeK13Intervals(kkm, saved.cMin, saved.intervalStep);

  return {
    kkm,
    cMin: intervals.cMin,
    intervalStep: intervals.bMin - intervals.cMin,
    skills:
      Array.isArray(saved.skills) && saved.skills.length > 0
        ? saved.skills.map((item, idx) => ({
            id: item.id || `k13_sub_${idx + 1}`,
            group: item.group === 'A' || item.group === 'B' || item.group === 'C' ? item.group : 'A',
            name: String(item.name ?? ''),
            ...(typeof item.score === 'number' && Number.isFinite(item.score)
              ? { score: Math.max(0, Math.min(100, Math.round(item.score))) }
              : {}),
            predicate: String(item.predicate ?? ''),
            description: String(item.description ?? ''),
          }))
        : defaults.skills,
    ekskul:
      Array.isArray(saved.ekskul) && saved.ekskul.length > 0
        ? saved.ekskul.map((e) => ({
            name: String(e.name ?? ''),
            predicate: String(e.predicate ?? ''),
            description: String(e.description ?? ''),
          }))
        : defaults.ekskul,
    prestasi:
      Array.isArray(saved.prestasi) && saved.prestasi.length > 0
        ? saved.prestasi.map((p) => ({
            jenis: String(p.jenis ?? ''),
            description: String(p.description ?? ''),
          }))
        : defaults.prestasi,
    sakit: Number.isFinite(Number(saved.sakit))
      ? Math.max(0, Math.floor(Number(saved.sakit)))
      : defaults.sakit,
    izin: Number.isFinite(Number(saved.izin))
      ? Math.max(0, Math.floor(Number(saved.izin)))
      : defaults.izin,
    tanpaKeterangan: Number.isFinite(Number(saved.tanpaKeterangan))
      ? Math.max(0, Math.floor(Number(saved.tanpaKeterangan)))
      : defaults.tanpaKeterangan,
    catatanWali: typeof saved.catatanWali === 'string' ? saved.catatanWali : defaults.catatanWali,
    tanggapanOrangTua:
      typeof saved.tanggapanOrangTua === 'string'
        ? saved.tanggapanOrangTua
        : defaults.tanggapanOrangTua,
    kenaikanKelas:
      typeof saved.kenaikanKelas === 'string' && saved.kenaikanKelas.trim()
        ? saved.kenaikanKelas
        : defaults.kenaikanKelas,
    kotaTanggal:
      typeof saved.kotaTanggal === 'string' && saved.kotaTanggal.trim()
        ? saved.kotaTanggal
        : school.kotaTanggal,
    updatedAt: saved.updatedAt,
  };
}

export function makeK13RecordKey(
  studentId: string,
  semester?: string | null,
  tahunPelajaran?: string | null
): string {
  const sid = String(studentId || 'draft').trim();
  const sem = normalizeSemesterKey(semester) || '1';
  const yr = normalizeTahunPelajaran(tahunPelajaran) || 'default';
  return `${sid}__${sem}__${yr}`;
}

export function sanitizeK13Meta(
  raw: Partial<K13ReportMeta> | null | undefined,
  fallback?: K13ReportMeta
): K13ReportMeta {
  const base = fallback ?? createDefaultK13Meta();
  if (!raw || typeof raw !== 'object') return base;
  const kkm =
    typeof raw.kkm === 'number' && Number.isFinite(raw.kkm)
      ? Math.max(0, Math.min(100, Math.round(raw.kkm)))
      : base.kkm;
  const intervals = computeK13Intervals(kkm, raw.cMin, raw.intervalStep);

  return {
    kkm,
    cMin: intervals.cMin,
    intervalStep: intervals.bMin - intervals.cMin,
    skills:
      Array.isArray(raw.skills) && raw.skills.length > 0
        ? raw.skills.map((item, idx) => {
            const rawScore = Number(item?.score);
            const hasScore =
              item?.score !== undefined &&
              item?.score !== null &&
              String(item.score).trim() !== '' &&
              Number.isFinite(rawScore);
            return {
              id: String(item?.id || `k13_sub_${idx + 1}`),
              group:
                item?.group === 'A' || item?.group === 'B' || item?.group === 'C'
                  ? item.group
                  : 'A',
              name: String(item?.name ?? ''),
              ...(hasScore ? { score: Math.max(0, Math.min(100, Math.round(rawScore))) } : {}),
              predicate: String(item?.predicate ?? ''),
              description: String(item?.description ?? ''),
            };
          })
        : base.skills,
    ekskul:
      Array.isArray(raw.ekskul) && raw.ekskul.length > 0
        ? raw.ekskul.map((e) => ({
            name: String(e?.name ?? ''),
            predicate: String(e?.predicate ?? ''),
            description: String(e?.description ?? ''),
          }))
        : base.ekskul,
    prestasi:
      Array.isArray(raw.prestasi) && raw.prestasi.length > 0
        ? raw.prestasi.map((p) => ({
            jenis: String(p?.jenis ?? ''),
            description: String(p?.description ?? ''),
          }))
        : base.prestasi,
    sakit: Number.isFinite(Number(raw.sakit))
      ? Math.max(0, Math.floor(Number(raw.sakit)))
      : base.sakit,
    izin: Number.isFinite(Number(raw.izin))
      ? Math.max(0, Math.floor(Number(raw.izin)))
      : base.izin,
    tanpaKeterangan: Number.isFinite(Number(raw.tanpaKeterangan))
      ? Math.max(0, Math.floor(Number(raw.tanpaKeterangan)))
      : base.tanpaKeterangan,
    catatanWali: typeof raw.catatanWali === 'string' ? raw.catatanWali : base.catatanWali,
    tanggapanOrangTua:
      typeof raw.tanggapanOrangTua === 'string'
        ? raw.tanggapanOrangTua
        : base.tanggapanOrangTua,
    kenaikanKelas:
      typeof raw.kenaikanKelas === 'string' && raw.kenaikanKelas.trim()
        ? raw.kenaikanKelas
        : base.kenaikanKelas,
    kotaTanggal:
      typeof raw.kotaTanggal === 'string' && raw.kotaTanggal.trim()
        ? raw.kotaTanggal
        : base.kotaTanggal,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

export function getAllK13ReportMetaMap(): Record<string, K13ReportMeta> {
  return readAllK13Meta();
}

export function mergeRemoteK13MetaMap(
  remoteMap: Record<string, Partial<K13ReportMeta>>
): Record<string, K13ReportMeta> {
  const local = readAllK13Meta();
  const next: Record<string, K13ReportMeta> = { ...local };
  for (const [key, remoteVal] of Object.entries(remoteMap)) {
    if (!key || !remoteVal || typeof remoteVal !== 'object') continue;
    const prev = local[key];
    const remoteTime = typeof remoteVal.updatedAt === 'string' ? remoteVal.updatedAt : '';
    const localTime = typeof prev?.updatedAt === 'string' ? prev.updatedAt : '';
    if (!prev || !localTime || (remoteTime && remoteTime >= localTime)) {
      next[key] = sanitizeK13Meta(remoteVal, prev);
    }
  }
  writeAllK13Meta(next);
  return next;
}

export function saveK13ReportMeta(
  studentId: string,
  semester: string | undefined,
  tahunPelajaran: string | undefined,
  meta: K13ReportMeta
): string {
  if (!studentId) return '';
  const key = makeK13RecordKey(studentId, semester, tahunPelajaran);
  const all = readAllK13Meta();
  all[key] = {
    ...meta,
    updatedAt: meta.updatedAt || new Date().toISOString(),
  };
  writeAllK13Meta(all);
  return key;
}

export function formatK13Score(score: number | undefined): string {
  if (typeof score !== 'number' || !Number.isFinite(score)) return '';
  return formatFinalScore(score);
}
