import { AppLogoColor, AppLogoPreset, SasDatabase, Subject } from '../types/sas';

export const DEFAULT_APP_NAME = 'RaporSAS';
export const DEFAULT_LOGO_PRESET: AppLogoPreset = 'spreadsheet';
export const DEFAULT_LOGO_COLOR: AppLogoColor = 'blue';

export const REPORT_FONT_SIZE_OPTIONS = [8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13] as const;
export const DEFAULT_REPORT_FONT_SIZE = 10.5;

export function normalizeReportFontSize(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_REPORT_FONT_SIZE;
  const clamped = Math.max(8.5, Math.min(13, num));
  return Math.round(clamped * 2) / 2;
}

export function getReportFontSizeClass(value: unknown): string {
  const size = normalizeReportFontSize(value);
  return `report-font-${String(size).replace('.', '_')}`;
}

export function getAppName(appName?: string): string {
  const cleaned = typeof appName === 'string' ? appName.trim() : '';
  return cleaned || DEFAULT_APP_NAME;
}

export function sanitizeAppLogoPreset(val?: string): AppLogoPreset {
  switch (val) {
    case 'spreadsheet':
    case 'graduation':
    case 'book':
    case 'award':
    case 'school':
    case 'shield':
      return val;
    default:
      return DEFAULT_LOGO_PRESET;
  }
}

export function sanitizeAppLogoColor(val?: string): AppLogoColor {
  switch (val) {
    case 'blue':
    case 'emerald':
    case 'indigo':
    case 'rose':
    case 'slate':
    case 'amber':
      return val;
    default:
      return DEFAULT_LOGO_COLOR;
  }
}

export function sanitizeAppLogoUrl(val?: string): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (
    trimmed.length <= 300 &&
    (/^https:\/\/.+/i.test(trimmed) || /^\/api\/brand\/logo(\?v=[0-9]+)?$/.test(trimmed))
  ) {
    return trimmed;
  }
  if (
    trimmed.length <= 220000 &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return trimmed;
  }
  return '';
}

export const DEFAULT_SUBJECT_GROUP = 'A. Kelompok Mata Pelajaran Umum';
export const WAJIB_SUBJECT_GROUP = 'Mata Pelajaran Wajib';
export const PILIHAN_SUBJECT_GROUP = 'Mata Pelajaran Pilihan';

const LEGACY_ONLY_SUBJECT_IDS = new Set(['bio', 'fisika', 'kimia', 'geo', 'informatika']);
const FASE_F_EXCLUSIVE_SUBJECT_IDS = ['seni_budaya', 'bindo_lanjut', 'bing_lanjut'];

const WAJIB_CANONICAL_NAMES = new Set([
  'pendidikan agama islam dan budi pekerti',
  'pendidikan pancasila',
  'bahasa indonesia',
  'matematika',
  'bahasa inggris',
  'pendidikan jasmani, olahraga, dan kesehatan',
  'sejarah',
  'seni dan budaya',
  'muatan lokal bahasa daerah',
]);

const DEFAULT_CHECKED_PILIHAN_IDS = new Set([
  'ekonomi',
  'bing_lanjut',
  'pkwu',
  'geo',
  'sejarah_lanjut',
]);

const DEFAULT_CHECKED_PILIHAN_NAMES = new Set([
  'ekonomi',
  'bahasa inggris tingkat lanjut',
  'prakarya dan kewirausahaan',
  'geografi',
  'sejarah tingkat lanjut',
]);

export const IPA_COMBINED_SUBJECT_ID = 'ipa';
export const IPA_COMBINED_SUBJECT_NAME = 'Ilmu Pengetahuan Alam (IPA)';

const IPA_COMPONENT_IDS = new Set(['fisika', 'kimia', 'bio']);
const IPA_COMPONENT_NAMES = new Set(['fisika', 'kimia', 'biologi']);

export function isIpaCombinedSubject(subj: Subject): boolean {
  const cleanName = subj.name.trim().toLowerCase();
  return (
    subj.id === IPA_COMBINED_SUBJECT_ID ||
    cleanName === 'ilmu pengetahuan alam (ipa)' ||
    cleanName === 'ilmu pengetahuan alam' ||
    cleanName === 'ipa'
  );
}

export function isIpaComponentSubject(subj: Subject): boolean {
  const cleanName = subj.name.trim().toLowerCase();
  return IPA_COMPONENT_IDS.has(subj.id) || IPA_COMPONENT_NAMES.has(cleanName);
}

export function getIpaComponentSubjects(subjects: Subject[]): Subject[] {
  const orderWeight = (subj: Subject): number => {
    const clean = subj.name.trim().toLowerCase();
    if (subj.id === 'fisika' || clean === 'fisika') return 1;
    if (subj.id === 'kimia' || clean === 'kimia') return 2;
    return 3;
  };
  return subjects.filter(isIpaComponentSubject).sort((a, b) => orderWeight(a) - orderWeight(b));
}

export function buildIpaCombinedSubject(order: number): Subject {
  return {
    id: IPA_COMBINED_SUBJECT_ID,
    name: IPA_COMBINED_SUBJECT_NAME,
    group: PILIHAN_SUBJECT_GROUP,
    order,
    teacherUsername: 'guru_ipa',
    teacherEmail: '',
    teacherName: 'Guru IPA (Fisika, Kimia, Biologi)',
    teacherNip: '',
  };
}

export const IPS_COMBINED_SUBJECT_ID = 'ips';
export const IPS_COMBINED_SUBJECT_NAME = 'Ilmu Pengetahuan Sosial (IPS)';

const IPS_COMPONENT_IDS = new Set(['sejarah', 'ekonomi', 'sosiologi', 'geo']);
const IPS_COMPONENT_NAMES = new Set(['sejarah', 'ekonomi', 'sosiologi', 'geografi']);

export function isIpsCombinedSubject(subj: Subject): boolean {
  const cleanName = subj.name.trim().toLowerCase();
  return (
    subj.id === IPS_COMBINED_SUBJECT_ID ||
    cleanName === 'ilmu pengetahuan sosial (ips)' ||
    cleanName === 'ilmu pengetahuan sosial' ||
    cleanName === 'ips'
  );
}

export function isIpsComponentSubject(subj: Subject): boolean {
  const cleanName = subj.name.trim().toLowerCase();
  return IPS_COMPONENT_IDS.has(subj.id) || IPS_COMPONENT_NAMES.has(cleanName);
}

export function getIpsComponentSubjects(subjects: Subject[]): Subject[] {
  const orderWeight = (subj: Subject): number => {
    const clean = subj.name.trim().toLowerCase();
    if (subj.id === 'sejarah' || clean === 'sejarah') return 1;
    if (subj.id === 'ekonomi' || clean === 'ekonomi') return 2;
    if (subj.id === 'sosiologi' || clean === 'sosiologi') return 3;
    return 4;
  };
  return subjects.filter(isIpsComponentSubject).sort((a, b) => orderWeight(a) - orderWeight(b));
}

export function buildIpsCombinedSubject(order: number): Subject {
  return {
    id: IPS_COMBINED_SUBJECT_ID,
    name: IPS_COMBINED_SUBJECT_NAME,
    group: PILIHAN_SUBJECT_GROUP,
    order,
    teacherUsername: 'guru_ips',
    teacherEmail: '',
    teacherName: 'Guru IPS',
    teacherNip: '',
  };
}

const DEFAULT_UNCHECKED_PILIHAN_IDS = new Set([
  'sosiologi',
  'bindo_lanjut',
  'bio',
  'fisika',
  'kimia',
  'informatika',
  IPA_COMBINED_SUBJECT_ID,
  IPS_COMBINED_SUBJECT_ID,
]);

const DEFAULT_UNCHECKED_PILIHAN_NAMES = new Set([
  'sosiologi',
  'bahasa indonesia tingkat lanjut',
  'biologi',
  'fisika',
  'kimia',
  'informatika',
  'ilmu pengetahuan alam (ipa)',
  'ilmu pengetahuan alam',
  'ipa',
  'ilmu pengetahuan sosial (ips)',
  'ilmu pengetahuan sosial',
  'ips',
]);

export function isPilihanSubject(subj: Subject): boolean {
  const grp = subj.group.toLowerCase();
  if (grp.includes('pilihan')) return true;
  if (grp.includes('wajib')) return false;
  const cleanName = subj.name.trim().toLowerCase();
  if (WAJIB_CANONICAL_NAMES.has(cleanName)) return false;
  if (
    DEFAULT_CHECKED_PILIHAN_IDS.has(subj.id) ||
    DEFAULT_CHECKED_PILIHAN_NAMES.has(cleanName) ||
    DEFAULT_UNCHECKED_PILIHAN_IDS.has(subj.id) ||
    DEFAULT_UNCHECKED_PILIHAN_NAMES.has(cleanName)
  ) {
    return true;
  }
  return false;
}

export function buildKurikulumMerdekaFaseFSubjects(existingSubjects: Subject[]): Subject[] {
  const byId = new Map(existingSubjects.map((s) => [s.id, s]));
  const byName = new Map(existingSubjects.map((s) => [s.name.trim().toLowerCase(), s]));

  const makeEntry = (
    id: string,
    name: string,
    group: string,
    order: number,
    fallbackUsername: string,
    fallbackTeacherName: string
  ): Subject => {
    const prev = byId.get(id) ?? byName.get(name.toLowerCase());
    return {
      id: prev?.id ?? id,
      name,
      group,
      order,
      teacherUsername: prev?.teacherUsername ?? fallbackUsername,
      teacherEmail: prev?.teacherEmail ?? '',
      teacherName: prev?.teacherName || fallbackTeacherName,
      teacherNip: prev?.teacherNip ?? '',
      hasPassword: prev?.hasPassword,
    };
  };

  const presetList: Subject[] = [
    makeEntry('pai', 'Pendidikan Agama Islam dan Budi Pekerti', WAJIB_SUBJECT_GROUP, 1, 'guru_pai', 'Guru PAI & Budi Pekerti'),
    makeEntry('pancasila', 'Pendidikan Pancasila', WAJIB_SUBJECT_GROUP, 2, 'guru_pancasila', 'Guru Pendidikan Pancasila'),
    makeEntry('bindo', 'Bahasa Indonesia', WAJIB_SUBJECT_GROUP, 3, 'guru_bindo', 'Guru Bahasa Indonesia'),
    makeEntry('mtk', 'Matematika', WAJIB_SUBJECT_GROUP, 4, 'guru_mtk', 'Guru Matematika'),
    makeEntry('bing', 'Bahasa Inggris', WAJIB_SUBJECT_GROUP, 5, 'guru_bing', 'Guru Bahasa Inggris'),
    makeEntry('pjok', 'Pendidikan Jasmani, Olahraga, dan Kesehatan', WAJIB_SUBJECT_GROUP, 6, 'guru_pjok', 'Guru PJOK'),
    makeEntry('sejarah', 'Sejarah', WAJIB_SUBJECT_GROUP, 7, 'guru_sejarah', 'Guru Sejarah'),
    makeEntry('seni_budaya', 'Seni dan Budaya', WAJIB_SUBJECT_GROUP, 8, 'guru_seni', 'Guru Seni dan Budaya'),
    makeEntry('mulok', 'Muatan Lokal Bahasa Daerah', WAJIB_SUBJECT_GROUP, 9, 'guru_mulok', 'Guru Bahasa Daerah'),
    makeEntry('sosiologi', 'Sosiologi', PILIHAN_SUBJECT_GROUP, 10, 'guru_sosiologi', 'Guru Sosiologi'),
    makeEntry('ekonomi', 'Ekonomi', PILIHAN_SUBJECT_GROUP, 11, 'guru_ekonomi', 'Guru Ekonomi'),
    makeEntry('bindo_lanjut', 'Bahasa Indonesia Tingkat Lanjut', PILIHAN_SUBJECT_GROUP, 12, 'guru_bindo_lanjut', 'Guru B. Indonesia Lanjut'),
    makeEntry('bing_lanjut', 'Bahasa Inggris Tingkat Lanjut', PILIHAN_SUBJECT_GROUP, 13, 'guru_bing_lanjut', 'Guru B. Inggris Lanjut'),
    makeEntry('pkwu', 'Prakarya dan Kewirausahaan', PILIHAN_SUBJECT_GROUP, 14, 'guru_pkwu', 'Guru PKWU'),
    makeEntry('bio', 'Biologi', PILIHAN_SUBJECT_GROUP, 15, 'guru_bio', 'Guru Biologi'),
    makeEntry('fisika', 'Fisika', PILIHAN_SUBJECT_GROUP, 16, 'guru_fisika', 'Guru Fisika'),
    makeEntry('kimia', 'Kimia', PILIHAN_SUBJECT_GROUP, 17, 'guru_kimia', 'Guru Kimia'),
    makeEntry('geo', 'Geografi', PILIHAN_SUBJECT_GROUP, 18, 'guru_geo', 'Guru Geografi'),
    makeEntry('informatika', 'Informatika', PILIHAN_SUBJECT_GROUP, 19, 'guru_informatika', 'Guru Informatika'),
    makeEntry('sejarah_lanjut', 'Sejarah Tingkat Lanjut', PILIHAN_SUBJECT_GROUP, 20, 'guru_sejarah_lanjut', 'Guru Sejarah Lanjut'),
    makeEntry(IPA_COMBINED_SUBJECT_ID, IPA_COMBINED_SUBJECT_NAME, PILIHAN_SUBJECT_GROUP, 21, 'guru_ipa', 'Guru IPA (Fisika, Kimia, Biologi)'),
    makeEntry(IPS_COMBINED_SUBJECT_ID, IPS_COMBINED_SUBJECT_NAME, PILIHAN_SUBJECT_GROUP, 22, 'guru_ips', 'Guru IPS'),
  ];

  const includedIds = new Set(presetList.map((s) => s.id));
  const includedNames = new Set(presetList.map((s) => s.name.trim().toLowerCase()));
  let extraOrder = presetList.length + 1;
  for (const existing of existingSubjects) {
    const cleanName = existing.name.trim().toLowerCase();
    if (!includedIds.has(existing.id) && !includedNames.has(cleanName)) {
      presetList.push({
        ...existing,
        group: existing.group.toLowerCase().includes('wajib')
          ? WAJIB_SUBJECT_GROUP
          : PILIHAN_SUBJECT_GROUP,
        order: extraOrder++,
      });
    }
  }

  return presetList;
}

export function resolveRaporAkhirSubjects(existingSubjects: Subject[]): Subject[] {
  const hasWajib = existingSubjects.some((s) => s.group.toLowerCase().includes('wajib'));
  const hasPilihan = existingSubjects.some((s) => s.group.toLowerCase().includes('pilihan'));
  const hasLegacyUmum = existingSubjects.some(
    (s) =>
      !s.group.toLowerCase().includes('wajib') &&
      !s.group.toLowerCase().includes('pilihan') &&
      LEGACY_ONLY_SUBJECT_IDS.has(s.id)
  );

  if ((hasWajib || hasPilihan) && !hasLegacyUmum) {
    const normalized = existingSubjects.map((s) =>
      isPilihanSubject(s)
        ? { ...s, group: PILIHAN_SUBJECT_GROUP }
        : s.group.toLowerCase().includes('wajib')
          ? s
          : { ...s, group: WAJIB_SUBJECT_GROUP }
    );
    const hasGeo = normalized.some(
      (s) => s.id === 'geo' || s.name.trim().toLowerCase() === 'geografi'
    );
    const hasSejarahLanjut = normalized.some(
      (s) =>
        s.id === 'sejarah_lanjut' ||
        s.name.trim().toLowerCase() === 'sejarah tingkat lanjut'
    );
    const appended: Subject[] = [...normalized];
    if (!hasGeo) {
      appended.push({
        id: 'geo',
        name: 'Geografi',
        group: PILIHAN_SUBJECT_GROUP,
        order: appended.length + 1,
        teacherUsername: 'guru_geo',
        teacherEmail: '',
        teacherName: 'Guru Geografi',
        teacherNip: '',
      });
    }
    if (!hasSejarahLanjut) {
      appended.push({
        id: 'sejarah_lanjut',
        name: 'Sejarah Tingkat Lanjut',
        group: PILIHAN_SUBJECT_GROUP,
        order: appended.length + 1,
        teacherUsername: 'guru_sejarah_lanjut',
        teacherEmail: '',
        teacherName: 'Guru Sejarah Lanjut',
        teacherNip: '',
      });
    }
    const hasIpa = appended.some(isIpaCombinedSubject);
    if (!hasIpa) {
      appended.push(buildIpaCombinedSubject(appended.length + 1));
    }
    const hasIps = appended.some(isIpsCombinedSubject);
    if (!hasIps) {
      appended.push(buildIpsCombinedSubject(appended.length + 1));
    }
    return appended;
  }

  return buildKurikulumMerdekaFaseFSubjects(existingSubjects);
}

export function getDefaultRaporEnrolledSubjectIds(subjects: Subject[]): string[] {
  return subjects
    .filter((s) => {
      if (!isPilihanSubject(s)) return true;
      const cleanName = s.name.trim().toLowerCase();
      if (
        DEFAULT_CHECKED_PILIHAN_IDS.has(s.id) ||
        DEFAULT_CHECKED_PILIHAN_NAMES.has(cleanName)
      ) {
        return true;
      }
      if (
        DEFAULT_UNCHECKED_PILIHAN_IDS.has(s.id) ||
        DEFAULT_UNCHECKED_PILIHAN_NAMES.has(cleanName)
      ) {
        return false;
      }
      return true;
    })
    .map((s) => s.id);
}

export function normalizeStudentEnrollmentForRapor<T extends { enrolledSubjectIds: string[] }>(
  student: T,
  rawSubjects: Subject[],
  raporSubjects: Subject[]
): T {
  const defaultEnrolled = getDefaultRaporEnrolledSubjectIds(raporSubjects);
  const prevIds = student.enrolledSubjectIds ?? [];
  const prevSet = new Set(prevIds);
  const hasFaseFExclusive = FASE_F_EXCLUSIVE_SUBJECT_IDS.some((id) => prevSet.has(id));
  const hasLegacyOnly = prevIds.some((id) => LEGACY_ONLY_SUBJECT_IDS.has(id));

  const hasGeo = raporSubjects.some(
    (s) => s.id === 'geo' || s.name.trim().toLowerCase() === 'geografi'
  );
  const hasSejarahLanjut = raporSubjects.some(
    (s) =>
      s.id === 'sejarah_lanjut' ||
      s.name.trim().toLowerCase() === 'sejarah tingkat lanjut'
  );
  const hasUncheckedBioFisKimInf =
    prevSet.has('bio') && prevSet.has('fisika') && prevSet.has('kimia') && prevSet.has('informatika');
  const isOldPreset =
    prevSet.has('sosiologi') &&
    prevSet.has('bindo_lanjut') &&
    !prevSet.has('geo') &&
    !prevIds.some((id) => {
      const sub = raporSubjects.find((s) => s.id === id);
      return sub?.name.trim().toLowerCase() === 'sejarah tingkat lanjut';
    });

  const hasWajib = rawSubjects.some((s) => s.group.toLowerCase().includes('wajib'));
  const hasPilihan = rawSubjects.some((s) => s.group.toLowerCase().includes('pilihan'));

  if (
    prevIds.length === 0 ||
    (hasLegacyOnly && !hasFaseFExclusive) ||
    hasUncheckedBioFisKimInf ||
    (hasGeo && hasSejarahLanjut && isOldPreset) ||
    !(hasWajib && hasPilihan)
  ) {
    return {
      ...student,
      enrolledSubjectIds: defaultEnrolled,
    };
  }
  return student;
}

const ALL_DEFAULT_SUBJECT_IDS = [
  'pai',
  'pancasila',
  'bindo',
  'bing',
  'mtk',
  'bio',
  'fisika',
  'kimia',
  'geo',
  'sejarah',
  'sosiologi',
  'ekonomi',
  'pjok',
  'pkwu',
  'informatika',
  'mulok',
];

export const DEFAULT_DATABASE: SasDatabase = {
  school: {
    appName: DEFAULT_APP_NAME,
    appLogoUrl: '',
    appLogoPreset: DEFAULT_LOGO_PRESET,
    appLogoColor: DEFAULT_LOGO_COLOR,
    namaSekolah: 'SMA NEGERI 2 PASURUAN',
    alamatSekolah: 'JL. PANGLIMA SUDIRMAN 163',
    kelas: 'X-7',
    fase: 'E',
    semester: '2',
    tahunPelajaran: '2024/2025',
    kotaTanggal: 'Pasuruan, 17 April 2025',
    waliKelasNama: 'Ika Hardiana, S.Pd',
    waliKelasNip: '198606182022212050',
    kepalaSekolahNama: 'Drs. Abdul Rokhim, M.Si',
    kepalaSekolahNip: '196606101990031017',
    kkmDefault: 75,
    classes: ['X-7', 'X-8'],
  },
  subjects: [
    { id: 'pai', name: 'Pendidikan Agama Islam dan Budi Pekerti', group: DEFAULT_SUBJECT_GROUP, order: 1, teacherUsername: 'guru_pai', teacherName: 'Guru PAI & Budi Pekerti', teacherNip: '' },
    { id: 'pancasila', name: 'Pendidikan Pancasila', group: DEFAULT_SUBJECT_GROUP, order: 2, teacherUsername: 'guru_pancasila', teacherName: 'Guru Pendidikan Pancasila', teacherNip: '' },
    { id: 'bindo', name: 'Bahasa Indonesia', group: DEFAULT_SUBJECT_GROUP, order: 3, teacherUsername: 'guru_bindo', teacherName: 'Guru Bahasa Indonesia', teacherNip: '' },
    { id: 'bing', name: 'Bahasa Inggris', group: DEFAULT_SUBJECT_GROUP, order: 4, teacherUsername: 'guru_bing', teacherName: 'Guru Bahasa Inggris', teacherNip: '' },
    { id: 'mtk', name: 'Matematika', group: DEFAULT_SUBJECT_GROUP, order: 5, teacherUsername: 'guru_mtk', teacherName: 'Guru Matematika', teacherNip: '' },
    { id: 'bio', name: 'Biologi', group: DEFAULT_SUBJECT_GROUP, order: 6, teacherUsername: 'guru_bio', teacherName: 'Guru Biologi', teacherNip: '' },
    { id: 'fisika', name: 'Fisika', group: DEFAULT_SUBJECT_GROUP, order: 7, teacherUsername: 'guru_fisika', teacherName: 'Guru Fisika', teacherNip: '' },
    { id: 'kimia', name: 'Kimia', group: DEFAULT_SUBJECT_GROUP, order: 8, teacherUsername: 'guru_kimia', teacherName: 'Guru Kimia', teacherNip: '' },
    { id: 'geo', name: 'Geografi', group: DEFAULT_SUBJECT_GROUP, order: 9, teacherUsername: 'guru_geo', teacherName: 'Guru Geografi', teacherNip: '' },
    { id: 'sejarah', name: 'Sejarah', group: DEFAULT_SUBJECT_GROUP, order: 10, teacherUsername: 'guru_sejarah', teacherName: 'Guru Sejarah', teacherNip: '' },
    { id: 'sosiologi', name: 'Sosiologi', group: DEFAULT_SUBJECT_GROUP, order: 11, teacherUsername: 'guru_sosiologi', teacherName: 'Guru Sosiologi', teacherNip: '' },
    { id: 'ekonomi', name: 'Ekonomi', group: DEFAULT_SUBJECT_GROUP, order: 12, teacherUsername: 'guru_ekonomi', teacherName: 'Guru Ekonomi', teacherNip: '' },
    { id: 'pjok', name: 'Pendidikan Jasmani, Olahraga, dan Kesehatan', group: DEFAULT_SUBJECT_GROUP, order: 13, teacherUsername: 'guru_pjok', teacherName: 'Guru PJOK', teacherNip: '' },
    { id: 'pkwu', name: 'Prakarya dan Kewirausahaan', group: DEFAULT_SUBJECT_GROUP, order: 14, teacherUsername: 'guru_pkwu', teacherName: 'Guru PKWU', teacherNip: '' },
    { id: 'informatika', name: 'Informatika', group: DEFAULT_SUBJECT_GROUP, order: 15, teacherUsername: 'guru_informatika', teacherName: 'Guru Informatika', teacherNip: '' },
    { id: 'mulok', name: 'Muatan Lokal Bahasa Daerah', group: DEFAULT_SUBJECT_GROUP, order: 16, teacherUsername: 'guru_mulok', teacherName: 'Guru Bahasa Daerah', teacherNip: '' },
  ],
  students: [
    {
      id: 'stu-florean',
      name: 'FLOREAN FEBIOLA ARISANDI',
      nis: '13154',
      nisn: '0097890979',
      kelas: 'X-7',
      enrolledSubjectIds: [...ALL_DEFAULT_SUBJECT_IDS],
      scores: {
        pai: [82, 85, 85],
        pancasila: [79, 86],
        bindo: [82, 60],
        bing: [82, 84],
        mtk: [80, 70],
        bio: [75, 65],
        fisika: [88, 53, 20],
        kimia: [36.67, 86.67],
        geo: [78, 70, 78, 70],
        sejarah: [65, 5],
        sosiologi: [70, 70],
        ekonomi: [84, 84],
        pjok: [83, 87],
        pkwu: [75, 75],
        informatika: [75],
        mulok: [80, 85, 85, 95],
      },
      attendance: { sakit: 8, izin: 0, tanpaKeterangan: 0 },
      catatan: 'Tetap semangat dalam belajar dan terus tingkatkan prestasimu!',
    },
    {
      id: 'stu-alifia',
      name: 'ALIFIA PUTRI RAMADHANI',
      nis: '13142',
      nisn: '0094128831',
      kelas: 'X-7',
      enrolledSubjectIds: [...ALL_DEFAULT_SUBJECT_IDS],
      scores: {
        pai: [88, 90, 89],
        pancasila: [85, 87],
        bindo: [86, 84],
        bing: [88, 90],
        mtk: [82, 86],
        bio: [84, 85],
        fisika: [78, 82, 80],
        kimia: [80, 84],
        geo: [85, 86, 84, 85],
        sejarah: [84, 82],
        sosiologi: [86, 88],
        ekonomi: [87, 89],
        pjok: [86, 88],
        pkwu: [84, 86],
        informatika: [88, 90],
        mulok: [84, 86, 85, 88],
      },
      attendance: { sakit: 1, izin: 0, tanpaKeterangan: 0 },
      catatan: 'Prestasi akademik sangat baik dan konsisten. Pertahankan semangat belajarmu!',
    },
    {
      id: 'stu-bagas',
      name: 'BAGAS PRATAMA WIJAYA',
      nis: '13148',
      nisn: '0095517204',
      kelas: 'X-7',
      enrolledSubjectIds: [...ALL_DEFAULT_SUBJECT_IDS],
      scores: {
        pai: [80, 82, 84],
        pancasila: [78, 80],
        bindo: [76, 78],
        bing: [74, 76],
        mtk: [72, 78],
        bio: [75, 77],
        fisika: [70, 76, 74],
        kimia: [72, 75],
        geo: [78, 80, 76, 78],
        sejarah: [75, 77],
        sosiologi: [78, 80],
        ekonomi: [76, 78],
        pjok: [88, 90],
        pkwu: [80, 82],
        informatika: [84, 86],
        mulok: [78, 80, 80, 82],
      },
      attendance: { sakit: 2, izin: 1, tanpaKeterangan: 0 },
      catatan: 'Perkembangan belajar sudah baik, tingkatkan latihan soal pada mata pelajaran eksakta.',
    },
    {
      id: 'stu-dimas',
      name: 'DIMAS SAPUTRA PRATAMA',
      nis: '13201',
      nisn: '0098112233',
      kelas: 'X-8',
      enrolledSubjectIds: [...ALL_DEFAULT_SUBJECT_IDS],
      scores: {
        pai: [85, 87, 86],
        pancasila: [82, 84],
        bindo: [80, 82],
        bing: [78, 80],
        mtk: [84, 88],
        bio: [80, 82],
        fisika: [76, 80, 78],
        kimia: [78, 82],
        geo: [82, 84, 80, 82],
        sejarah: [80, 82],
        sosiologi: [81, 83],
        ekonomi: [84, 86],
        pjok: [88, 90],
        pkwu: [82, 84],
        informatika: [86, 88],
        mulok: [82, 84, 84, 86],
      },
      attendance: { sakit: 0, izin: 1, tanpaKeterangan: 0 },
      catatan: 'Aktif berdiskusi di kelas dan menjaga konsistensi belajar.',
    },
    {
      id: 'stu-nadia',
      name: 'NADIA KUSUMA WARDANI',
      nis: '13202',
      nisn: '0098112244',
      kelas: 'X-8',
      enrolledSubjectIds: [...ALL_DEFAULT_SUBJECT_IDS],
      scores: {
        pai: [90, 92, 91],
        pancasila: [88, 90],
        bindo: [89, 91],
        bing: [90, 92],
        mtk: [86, 88],
        bio: [87, 89],
        fisika: [84, 86, 85],
        kimia: [85, 87],
        geo: [88, 90, 88, 90],
        sejarah: [86, 88],
        sosiologi: [89, 91],
        ekonomi: [90, 92],
        pjok: [86, 88],
        pkwu: [88, 90],
        informatika: [91, 93],
        mulok: [88, 90, 90, 92],
      },
      attendance: { sakit: 1, izin: 0, tanpaKeterangan: 0 },
      catatan: 'Capaian belajar sangat baik di seluruh mata pelajaran.',
    },
  ],
  printOptions: {
    showOverallAverageRow: false,
    showQrSignatures: true,
    showParentSignLine: true,
    paperSize: 'A4',
    reportFormat: 'rapor_akhir',
    fontSize: DEFAULT_REPORT_FONT_SIZE,
  },
};
