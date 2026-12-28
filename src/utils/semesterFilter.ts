export const ACTIVE_SEMESTER_STORAGE_KEY = 'raporsas_active_semester_v1';
export const ACTIVE_TAHUN_STORAGE_KEY = 'raporsas_active_tahun_pelajaran_v1';

export interface AcademicPeriod {
  key: string;
  semester: string;
  tahunPelajaran: string;
  label: string;
}

/**
 * Normalizes varied semester inputs (e.g., "1", "I", "Ganjil", "Semester 1")
 * into a canonical key ("1", "2", or trimmed uppercase for custom values).
 */
export function normalizeSemesterKey(raw?: string | null): string {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned) return '';

  const lower = cleaned
    .toLowerCase()
    .replace(/\bsemester\b/g, '')
    .replace(/\bsem\.?\b/g, '')
    .replace(/[()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!lower) return '';
  if (
    lower === '1' ||
    lower === 'i' ||
    lower === 'ganjil' ||
    lower === 'gasal' ||
    /^1\b/.test(lower) ||
    lower.includes('ganjil') ||
    lower.includes('gasal')
  ) {
    return '1';
  }
  if (
    lower === '2' ||
    lower === 'ii' ||
    lower === 'genap' ||
    /^2\b/.test(lower) ||
    lower.includes('genap')
  ) {
    return '2';
  }
  return cleaned.toUpperCase();
}

/**
 * Normalizes academic year strings (e.g. "2025 / 2026", "2025-2026", "TA 2025/2026")
 * into canonical "YYYY/YYYY" format when possible.
 */
export function normalizeTahunPelajaran(raw?: string | null): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^(tahun\s*(pelajaran|ajaran)|t\.?\s*a\.?)\s*[:.-]?\s*/i, '')
    .trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^(\d{4})\s*[/\-–]\s*(\d{4})$/);
  if (match) {
    return `${match[1]}/${match[2]}`;
  }
  return cleaned.replace(/\s+/g, ' ');
}

export function formatSemesterShortLabel(semesterKey: string): string {
  const key = normalizeSemesterKey(semesterKey) || '2';
  return `Sem ${key}`;
}

export function formatSemesterWord(semesterKey: string): string {
  const key = normalizeSemesterKey(semesterKey) || '2';
  if (key === '1') return 'Ganjil';
  if (key === '2') return 'Genap';
  return `Sem ${key}`;
}

export function formatSemesterLongLabel(semesterKey: string): string {
  const key = normalizeSemesterKey(semesterKey) || '2';
  if (key === '1') return 'Semester 1 (Ganjil)';
  if (key === '2') return 'Semester 2 (Genap)';
  return `Semester ${key}`;
}

export function formatAcademicPeriodLabel(semesterKey: string, tahunPelajaran: string): string {
  const semWord = formatSemesterWord(semesterKey);
  const year = normalizeTahunPelajaran(tahunPelajaran);
  return year ? `${year} ${semWord}` : formatSemesterLongLabel(semesterKey);
}

export function makeAcademicPeriodKey(semesterKey: string, tahunPelajaran: string): string {
  const sem = normalizeSemesterKey(semesterKey) || '2';
  const year = normalizeTahunPelajaran(tahunPelajaran);
  return `${year}|${sem}`;
}

/**
 * Parses a combined string such as "2025/2026 Ganjil", "2024/2025 Genap",
 * "2025/2026|1", or "2025/2026 · Sem 2".
 */
export function parseAcademicPeriodValue(
  raw?: string | null
): { semester: string; tahunPelajaran: string } | null {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned) return null;

  if (cleaned.includes('|')) {
    const [yearPart, semPart] = cleaned.split('|');
    const tahunPelajaran = normalizeTahunPelajaran(yearPart);
    const semester = normalizeSemesterKey(semPart);
    if (tahunPelajaran && semester) return { semester, tahunPelajaran };
  }

  const yearMatch = cleaned.match(/(\d{4}\s*[/\-–]\s*\d{4})/);
  if (yearMatch) {
    const tahunPelajaran = normalizeTahunPelajaran(yearMatch[1]);
    const rest = cleaned.replace(yearMatch[0], ' ').replace(/[·,_-]+/g, ' ').trim();
    const semester = normalizeSemesterKey(rest);
    if (tahunPelajaran && semester) return { semester, tahunPelajaran };
  }

  return null;
}

export function getAvailableSemesters(
  defaultSemester?: string | null,
  students?: Array<{ semester?: string | null }>,
  entries?: Array<{ semester?: string | null }>
): string[] {
  const set = new Set<string>(['1', '2']);
  const defKey = normalizeSemesterKey(defaultSemester);
  if (defKey) set.add(defKey);
  if (students) {
    for (const s of students) {
      const k = normalizeSemesterKey(s.semester);
      if (k) set.add(k);
    }
  }
  if (entries) {
    for (const e of entries) {
      const k = normalizeSemesterKey(e.semester);
      if (k) set.add(k);
    }
  }
  return Array.from(set).sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a.localeCompare(b);
  });
}

export function getAvailableTahunPelajaran(
  defaultYear?: string | null,
  students?: Array<{ tahunPelajaran?: string | null }>,
  entries?: Array<{ tahunPelajaran?: string | null }>
): string[] {
  const set = new Set<string>(['2026/2027', '2025/2026', '2024/2025']);
  const defYear = normalizeTahunPelajaran(defaultYear);
  if (defYear) set.add(defYear);
  if (students) {
    for (const s of students) {
      const y = normalizeTahunPelajaran(s.tahunPelajaran);
      if (y) set.add(y);
    }
  }
  if (entries) {
    for (const e of entries) {
      const y = normalizeTahunPelajaran(e.tahunPelajaran);
      if (y) set.add(y);
    }
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function getAvailableAcademicPeriods(
  defaultSemester?: string | null,
  defaultYear?: string | null,
  students?: Array<{ semester?: string | null; tahunPelajaran?: string | null }>,
  entries?: Array<{ semester?: string | null; tahunPelajaran?: string | null }>
): AcademicPeriod[] {
  const years = getAvailableTahunPelajaran(defaultYear, students, entries);
  const semesters = getAvailableSemesters(defaultSemester, students, entries);
  const byKey = new Map<string, AcademicPeriod>();

  for (const year of years) {
    for (const sem of semesters) {
      const key = makeAcademicPeriodKey(sem, year);
      if (!byKey.has(key)) {
        byKey.set(key, {
          key,
          semester: sem,
          tahunPelajaran: year,
          label: formatAcademicPeriodLabel(sem, year),
        });
      }
    }
  }

  return Array.from(byKey.values());
}

/**
 * Matches a student or report entry against the currently selected semester.
 * Legacy records with a blank semester belong to `defaultSchoolSemester`.
 */
export function matchesSemester(
  recordSemester: string | undefined | null,
  activeSemester: string,
  defaultSchoolSemester?: string | null
): boolean {
  const targetKey =
    normalizeSemesterKey(activeSemester) || normalizeSemesterKey(defaultSchoolSemester) || '2';
  const fallbackKey = normalizeSemesterKey(defaultSchoolSemester) || targetKey;
  const recKey = normalizeSemesterKey(recordSemester) || fallbackKey;
  return recKey === targetKey;
}

/**
 * Matches a student or report entry against the currently selected academic year.
 * Legacy records with a blank tahunPelajaran belong to `defaultSchoolYear`.
 */
export function matchesTahunPelajaran(
  recordYear: string | undefined | null,
  activeYear: string,
  defaultSchoolYear?: string | null
): boolean {
  const targetYear =
    normalizeTahunPelajaran(activeYear) || normalizeTahunPelajaran(defaultSchoolYear);
  if (!targetYear) return true;
  const fallbackYear = normalizeTahunPelajaran(defaultSchoolYear) || targetYear;
  const recYear = normalizeTahunPelajaran(recordYear) || fallbackYear;
  return recYear === targetYear;
}

export function matchesAcademicPeriod(
  recordSemester: string | undefined | null,
  recordYear: string | undefined | null,
  activeSemester: string,
  activeYear: string,
  defaultSchoolSemester?: string | null,
  defaultSchoolYear?: string | null
): boolean {
  return (
    matchesSemester(recordSemester, activeSemester, defaultSchoolSemester) &&
    matchesTahunPelajaran(recordYear, activeYear, defaultSchoolYear)
  );
}

export function loadActiveSemesterPref(): string | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SEMESTER_STORAGE_KEY);
    const key = normalizeSemesterKey(raw);
    return key || null;
  } catch {
    return null;
  }
}

export function saveActiveSemesterPref(semester: string): void {
  const key = normalizeSemesterKey(semester);
  if (!key) return;
  try {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, key);
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

export function loadActiveTahunPelajaranPref(): string | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_TAHUN_STORAGE_KEY);
    const year = normalizeTahunPelajaran(raw);
    return year || null;
  } catch {
    return null;
  }
}

export function saveActiveTahunPelajaranPref(tahunPelajaran: string): void {
  const year = normalizeTahunPelajaran(tahunPelajaran);
  if (!year) return;
  try {
    window.localStorage.setItem(ACTIVE_TAHUN_STORAGE_KEY, year);
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

export function saveActiveAcademicPeriodPref(semester: string, tahunPelajaran: string): void {
  saveActiveSemesterPref(semester);
  saveActiveTahunPelajaranPref(tahunPelajaran);
}

/**
 * Composite key combining normalized class name and academic year
 * so Wali Kelas records can be scoped per academic year without colliding.
 */
export function makeWaliAccountYearKey(
  className: string,
  tahunPelajaran?: string | null
): string {
  const cls = String(className ?? '').trim().toLowerCase();
  const yr = normalizeTahunPelajaran(tahunPelajaran);
  return `${cls}__${yr}`;
}

/**
 * Checks whether a Wali Kelas account record explicitly matches both
 * the class name and the target academic year (or both have unset year).
 */
export function isExactWaliAccountForYear(
  account: { className: string; tahunPelajaran?: string | null },
  className: string,
  tahunPelajaran?: string | null
): boolean {
  const cls = String(className ?? '').trim().toLowerCase();
  if (!cls || String(account.className ?? '').trim().toLowerCase() !== cls) return false;
  return normalizeTahunPelajaran(account.tahunPelajaran) === normalizeTahunPelajaran(tahunPelajaran);
}

/**
 * Resolves the Wali Kelas account for a given class and academic year:
 * 1. Exact (className, tahunPelajaran) match
 * 2. Legacy fallback record for className with blank tahunPelajaran
 * Never returns an account explicitly tagged for a different academic year.
 */
export function resolveWaliAccountForClass<
  T extends { className: string; tahunPelajaran?: string | null }
>(
  accounts: T[],
  className: string,
  tahunPelajaran?: string | null
): T | undefined {
  const cls = String(className ?? '').trim().toLowerCase();
  if (!cls) return undefined;
  const targetYear = normalizeTahunPelajaran(tahunPelajaran);
  if (targetYear) {
    const exact = accounts.find(
      (a) =>
        String(a.className ?? '').trim().toLowerCase() === cls &&
        normalizeTahunPelajaran(a.tahunPelajaran) === targetYear
    );
    if (exact) return exact;
    return accounts.find(
      (a) =>
        String(a.className ?? '').trim().toLowerCase() === cls &&
        !normalizeTahunPelajaran(a.tahunPelajaran)
    );
  }
  const legacy = accounts.find(
    (a) =>
      String(a.className ?? '').trim().toLowerCase() === cls &&
      !normalizeTahunPelajaran(a.tahunPelajaran)
  );
  return legacy ?? accounts.find((a) => String(a.className ?? '').trim().toLowerCase() === cls);
}

