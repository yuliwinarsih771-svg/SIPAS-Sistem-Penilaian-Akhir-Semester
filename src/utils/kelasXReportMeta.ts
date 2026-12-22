export interface KelasXReportMeta {
  kenaikanKelas?: string;
  ekskulPredicates?: string[];
}

const STORAGE_KEY = 'raporsas_kelas_x_meta_v1';

export const PREDIKAT_EKSKUL_OPTIONS = [
  '',
  'Sangat Baik',
  'Baik',
  'Cukup',
  'Kurang',
] as const;

export const KENAIKAN_KELAS_PRESETS = [
  'Naik ke kelas XI',
  'Naik ke kelas XII',
  'Lulus',
  'Tinggal di kelas X',
  'Tinggal di kelas XI',
] as const;

export function isSemesterSatu(semester?: string): boolean {
  const normalized = (semester ?? '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized === '1' ||
    normalized === 'i' ||
    normalized === 'ganjil' ||
    normalized === 'gasal' ||
    /^1\s*[\(\-\/\s]/.test(normalized) ||
    /^semester\s*(1|i|ganjil|gasal)\b/.test(normalized) ||
    normalized.includes('ganjil') ||
    normalized.includes('gasal')
  );
}

export function getDefaultKenaikanKelas(kelas?: string): string {
  const normalized = (kelas ?? '').trim().toUpperCase();
  if (/^XI(\b|[-_\s])/.test(normalized) || normalized === '11') {
    return 'Naik ke kelas XII';
  }
  if (/^XII(\b|[-_\s])/.test(normalized) || normalized === '12') {
    return 'Lulus';
  }
  return 'Naik ke kelas XI';
}

function readAllMeta(): Record<string, KelasXReportMeta> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, KelasXReportMeta>;
  } catch {
    return {};
  }
}

function writeAllMeta(map: Record<string, KelasXReportMeta>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function loadKelasXReportMeta(
  studentKey: string | undefined,
  kelas?: string
): KelasXReportMeta {
  const defaultText = getDefaultKenaikanKelas(kelas);
  if (!studentKey) {
    return { kenaikanKelas: defaultText, ekskulPredicates: [] };
  }
  const all = readAllMeta();
  const saved = all[studentKey];
  return {
    kenaikanKelas: saved?.kenaikanKelas?.trim() ? saved.kenaikanKelas : defaultText,
    ekskulPredicates: Array.isArray(saved?.ekskulPredicates)
      ? saved.ekskulPredicates.map((p) => (typeof p === 'string' ? p : ''))
      : [],
  };
}

export function saveKelasXReportMeta(
  studentKey: string | undefined,
  meta: KelasXReportMeta
): void {
  if (!studentKey) return;
  const all = readAllMeta();
  all[studentKey] = {
    kenaikanKelas: (meta.kenaikanKelas ?? '').trim().slice(0, 120),
    ekskulPredicates: (meta.ekskulPredicates ?? [])
      .slice(0, 10)
      .map((p) => p.trim().slice(0, 40)),
  };
  writeAllMeta(all);
}
