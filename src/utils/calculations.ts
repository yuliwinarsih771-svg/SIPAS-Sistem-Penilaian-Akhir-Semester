import { Student, Subject } from '../types/sas';

/**
 * Calculates the arithmetic mean of a subject's sumatif scores.
 * Returns null if there are no valid numeric scores.
 */
export function calculateSubjectAverage(scores: number[] | undefined): number | null {
  if (!scores || scores.length === 0) return null;
  const valid = scores.filter((n) => typeof n === 'number' && !Number.isNaN(n) && Number.isFinite(n));
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, val) => acc + val, 0);
  return sum / valid.length;
}

/**
 * Formats a score to 2 decimal places (e.g., 84 -> "84.00", 53.666 -> "53.67").
 */
export function formatScore(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '-';
  return value.toFixed(2);
}

/**
 * Formats Rincian Nilai Sumatif string exactly like the official report:
 * "Nilai 1: 82.00, Nilai 2: 85.00, Nilai 3: 85.00"
 */
export function formatSumatifDetails(scores: number[] | undefined): string {
  if (!scores || scores.length === 0) return '-';
  const valid = scores.filter((n) => typeof n === 'number' && !Number.isNaN(n) && Number.isFinite(n));
  if (valid.length === 0) return '-';
  return valid.map((val, idx) => `Nilai ${idx + 1}: ${val.toFixed(2)}`).join(', ');
}

/**
 * Calculates a student's overall final average across all subjects that have scores.
 * Note: Uses rounded 2-decimal subject averages or raw subject averages consistently.
 * In Indonesian report cards, each subject's displayed Rerata Nilai (rounded to 2 decimals)
 * is averaged across all subjects.
 */
export function calculateStudentOverallAverage(
  student: Student,
  subjects: Subject[]
): {
  average: number | null;
  completedCount: number;
  totalSubjects: number;
  totalPoints: number;
  belowKkmCount: number;
} {
  return calculateStudentOverallWithKkm(student, subjects, 75);
}

export function calculateStudentOverallWithKkm(
  student: Student,
  subjects: Subject[],
  kkm: number
): {
  average: number | null;
  completedCount: number;
  totalSubjects: number;
  totalPoints: number;
  belowKkmCount: number;
} {
  let sum = 0;
  let completedCount = 0;
  let belowKkmCount = 0;

  for (const subject of subjects) {
    const avg = calculateSubjectAverage(student.scores[subject.id]);
    if (avg !== null) {
      const roundedAvg = Number(avg.toFixed(2));
      sum += roundedAvg;
      completedCount += 1;
      if (roundedAvg < kkm) {
        belowKkmCount += 1;
      }
    }
  }

  return {
    average: completedCount > 0 ? sum / completedCount : null,
    completedCount,
    totalSubjects: subjects.length,
    totalPoints: sum,
    belowKkmCount,
  };
}

export interface RankedStudentEntry {
  student: Student;
  overall: {
    average: number | null;
    completedCount: number;
    totalSubjects: number;
    totalPoints: number;
    belowKkmCount: number;
  };
  rank: number;
}

/**
 * Computes sorted class entries and 1-indexed ranks based on accumulated score (totalPoints) descending.
 */
export function computeRankedClassList(
  students: Student[],
  subjects: Subject[],
  kkm = 75
): RankedStudentEntry[] {
  const withOverall = students.map((student) => ({
    student,
    overall: calculateStudentOverallWithKkm(student, subjects, kkm),
  }));

  withOverall.sort((a, b) => {
    const aHas = a.overall.completedCount > 0 ? 1 : 0;
    const bHas = b.overall.completedCount > 0 ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;

    const pointsDiff = Number(b.overall.totalPoints.toFixed(2)) - Number(a.overall.totalPoints.toFixed(2));
    if (Math.abs(pointsDiff) > 0.001) return pointsDiff;

    const avgDiff = (b.overall.average ?? -1) - (a.overall.average ?? -1);
    if (Math.abs(avgDiff) > 0.001) return avgDiff;

    return a.student.name.localeCompare(b.student.name);
  });

  let lastRank = 0;
  let lastPointsKey = '';

  return withOverall.map((item, idx) => {
    if (item.overall.completedCount === 0) {
      return { ...item, rank: idx + 1 };
    }
    const key = `${item.overall.totalPoints.toFixed(2)}__${(item.overall.average ?? 0).toFixed(2)}`;
    const rank = key === lastPointsKey ? lastRank : idx + 1;
    lastRank = rank;
    lastPointsKey = key;
    return { ...item, rank };
  });
}

/**
 * Computes class ranking (1-indexed) for all students based on accumulated score descending.
 */
export function computeClassRanks(
  students: Student[],
  subjects: Subject[]
): Record<string, number> {
  const ranked = computeRankedClassList(students, subjects);
  const rankMap: Record<string, number> = {};
  for (const item of ranked) {
    rankMap[item.student.id] = item.rank;
  }
  return rankMap;
}

export interface StudentClassRankInfo {
  rank: number;
  classSize: number;
  totalPoints: number;
  average: number | null;
  completedCount: number;
}

/**
 * Computes each student's ranking strictly within their own class.
 */
export function computePerClassRankMap(
  students: Student[],
  subjects: Subject[],
  defaultClass: string,
  kkm = 75
): Record<string, StudentClassRankInfo> {
  const byClass = new Map<string, Student[]>();
  for (const st of students) {
    const clsKey = (st.kelas || defaultClass || '').trim().toLowerCase();
    const list = byClass.get(clsKey) ?? [];
    list.push(st);
    byClass.set(clsKey, list);
  }

  const result: Record<string, StudentClassRankInfo> = {};
  for (const list of byClass.values()) {
    const ranked = computeRankedClassList(list, subjects, kkm);
    for (const entry of ranked) {
      result[entry.student.id] = {
        rank: entry.rank,
        classSize: list.length,
        totalPoints: entry.overall.totalPoints,
        average: entry.overall.average,
        completedCount: entry.overall.completedCount,
      };
    }
  }
  return result;
}

/**
 * Calculates class-wide average for a specific subject.
 */
export function calculateClassSubjectAverage(
  students: Student[],
  subjectId: string
): number | null {
  let sum = 0;
  let count = 0;
  for (const s of students) {
    const avg = calculateSubjectAverage(s.scores[subjectId]);
    if (avg !== null) {
      sum += avg;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

/**
 * Generates an automatic contextual Catatan Wali Kelas suggestion based on average & attendance.
 */
export function suggestWaliKelasNote(average: number | null, totalAbsence: number): string {
  if (average === null) {
    return 'Lengkapi seluruh penilaian sumatif semester ini dan terus tingkatkan semangat belajar.';
  }
  if (average >= 85 && totalAbsence <= 3) {
    return 'Prestasi belajar sangat baik dan konsisten. Pertahankan kedisiplinan serta terus kembangkan potensimu!';
  }
  if (average >= 75) {
    return 'Perkembangan belajar sudah baik. Tingkatkan ketekunan pada mata pelajaran yang masih perlu penguatan!';
  }
  return 'Tetap semangat dalam belajar dan terus tingkatkan prestasimu!';
}

/**
 * Groups subjects preserving order of first group appearance.
 */
export function groupSubjects(subjects: Subject[]): Array<{ group: string; items: Subject[] }> {
  const groups: Array<{ group: string; items: Subject[] }> = [];
  const map = new Map<string, Subject[]>();

  for (const subj of subjects) {
    const gName = subj.group.trim() || 'A. Kelompok Mata Pelajaran Umum';
    if (!map.has(gName)) {
      const arr: Subject[] = [];
      map.set(gName, arr);
      groups.push({ group: gName, items: arr });
    }
    map.get(gName)!.push(subj);
  }

  return groups;
}
