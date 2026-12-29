import { SchoolConfig, Student } from '../types/sas';

export interface IdentitasSiswaMeta {
  namaLengkap: string;
  nis: string;
  nisn: string;
  tempatTanggalLahir: string;
  jenisKelamin: string;
  agama: string;
  statusDalamKeluarga: string;
  anakKe: string;
  alamatPesertaDidik: string;
  telpPesertaDidik: string;
  sekolahAsal: string;
  diterimaDiKelas: string;
  diterimaPadaTanggal: string;
  namaAyah: string;
  namaIbu: string;
  alamatOrangTua: string;
  telpOrangTua: string;
  pekerjaanAyah: string;
  pekerjaanIbu: string;
  namaWali: string;
  alamatWali: string;
  telpWali: string;
  pekerjaanWali: string;
  kotaTanggal: string;
  fotoDataUrl: string;
  updatedAt?: string;
}

export const JENIS_KELAMIN_OPTIONS = ['Laki-laki', 'Perempuan'] as const;

export const AGAMA_OPTIONS = [
  'Islam',
  'Kristen',
  'Katolik',
  'Hindu',
  'Buddha',
  'Konghucu',
] as const;

export const STATUS_KELUARGA_OPTIONS = [
  'Anak Kandung',
  'Anak Tiri',
  'Anak Angkat',
] as const;

const STORAGE_KEY = 'raporsas_identitas_siswa_meta_v1';

function readAllStored(): Record<string, IdentitasSiswaMeta> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, IdentitasSiswaMeta>) : {};
  } catch {
    return {};
  }
}

function writeAllStored(map: Record<string, IdentitasSiswaMeta>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function createDefaultIdentitasMeta(
  student: Student | undefined,
  school: SchoolConfig
): IdentitasSiswaMeta {
  return {
    namaLengkap: (student?.name ?? '').toUpperCase(),
    nis: student?.nis ?? '',
    nisn: student?.nisn ?? '',
    tempatTanggalLahir: '',
    jenisKelamin: '',
    agama: 'Islam',
    statusDalamKeluarga: 'Anak Kandung',
    anakKe: '',
    alamatPesertaDidik: '',
    telpPesertaDidik: '',
    sekolahAsal: '',
    diterimaDiKelas: student?.kelas || school.kelas || '',
    diterimaPadaTanggal: '',
    namaAyah: '',
    namaIbu: '',
    alamatOrangTua: '',
    telpOrangTua: '',
    pekerjaanAyah: '',
    pekerjaanIbu: '',
    namaWali: '',
    alamatWali: '',
    telpWali: '',
    pekerjaanWali: '',
    kotaTanggal: school.kotaTanggal || '',
    fotoDataUrl: '',
  };
}

export function loadIdentitasMeta(
  student: Student | undefined,
  school: SchoolConfig
): IdentitasSiswaMeta {
  const defaults = createDefaultIdentitasMeta(student, school);
  if (!student?.id) return defaults;

  const map = readAllStored();
  const saved = map[student.id];
  if (!saved || typeof saved !== 'object') return defaults;

  return {
    ...defaults,
    ...saved,
    namaLengkap: saved.namaLengkap || defaults.namaLengkap,
    nis: saved.nis || defaults.nis,
    nisn: saved.nisn || defaults.nisn,
    diterimaDiKelas: saved.diterimaDiKelas || defaults.diterimaDiKelas,
    kotaTanggal: saved.kotaTanggal || defaults.kotaTanggal,
    fotoDataUrl:
      typeof saved.fotoDataUrl === 'string' && saved.fotoDataUrl.startsWith('data:image/')
        ? saved.fotoDataUrl
        : '',
  };
}

export function saveIdentitasMeta(studentId: string, meta: IdentitasSiswaMeta): void {
  if (!studentId) return;
  const map = readAllStored();
  map[studentId] = {
    ...meta,
    updatedAt: new Date().toISOString(),
  };
  writeAllStored(map);
}

export function getAllIdentitasMetaMap(): Record<string, IdentitasSiswaMeta> {
  return readAllStored();
}

export function mergeRemoteIdentitasMetaMap(
  remoteMap: Record<string, Partial<IdentitasSiswaMeta>>
): number {
  const local = readAllStored();
  let mergedCount = 0;
  for (const [studentId, remote] of Object.entries(remoteMap)) {
    if (!studentId || !remote || typeof remote !== 'object') continue;
    const prev = local[studentId];
    const remoteTs = String(remote.updatedAt || '');
    const localTs = String(prev?.updatedAt || '');
    if (!prev || remoteTs >= localTs) {
      local[studentId] = {
        namaLengkap: String(remote.namaLengkap ?? prev?.namaLengkap ?? ''),
        nis: String(remote.nis ?? prev?.nis ?? ''),
        nisn: String(remote.nisn ?? prev?.nisn ?? ''),
        tempatTanggalLahir: String(remote.tempatTanggalLahir ?? prev?.tempatTanggalLahir ?? ''),
        jenisKelamin: String(remote.jenisKelamin ?? prev?.jenisKelamin ?? ''),
        agama: String(remote.agama ?? prev?.agama ?? 'Islam'),
        statusDalamKeluarga: String(remote.statusDalamKeluarga ?? prev?.statusDalamKeluarga ?? 'Anak Kandung'),
        anakKe: String(remote.anakKe ?? prev?.anakKe ?? ''),
        alamatPesertaDidik: String(remote.alamatPesertaDidik ?? prev?.alamatPesertaDidik ?? ''),
        telpPesertaDidik: String(remote.telpPesertaDidik ?? prev?.telpPesertaDidik ?? ''),
        sekolahAsal: String(remote.sekolahAsal ?? prev?.sekolahAsal ?? ''),
        diterimaDiKelas: String(remote.diterimaDiKelas ?? prev?.diterimaDiKelas ?? ''),
        diterimaPadaTanggal: String(remote.diterimaPadaTanggal ?? prev?.diterimaPadaTanggal ?? ''),
        namaAyah: String(remote.namaAyah ?? prev?.namaAyah ?? ''),
        namaIbu: String(remote.namaIbu ?? prev?.namaIbu ?? ''),
        alamatOrangTua: String(remote.alamatOrangTua ?? prev?.alamatOrangTua ?? ''),
        telpOrangTua: String(remote.telpOrangTua ?? prev?.telpOrangTua ?? ''),
        pekerjaanAyah: String(remote.pekerjaanAyah ?? prev?.pekerjaanAyah ?? ''),
        pekerjaanIbu: String(remote.pekerjaanIbu ?? prev?.pekerjaanIbu ?? ''),
        namaWali: String(remote.namaWali ?? prev?.namaWali ?? ''),
        alamatWali: String(remote.alamatWali ?? prev?.alamatWali ?? ''),
        telpWali: String(remote.telpWali ?? prev?.telpWali ?? ''),
        pekerjaanWali: String(remote.pekerjaanWali ?? prev?.pekerjaanWali ?? ''),
        kotaTanggal: String(remote.kotaTanggal ?? prev?.kotaTanggal ?? ''),
        fotoDataUrl:
          typeof remote.fotoDataUrl === 'string' && remote.fotoDataUrl.startsWith('data:image/')
            ? remote.fotoDataUrl
            : prev?.fotoDataUrl ?? '',
        updatedAt: remoteTs || localTs || new Date().toISOString(),
      };
      mergedCount += 1;
    }
  }
  writeAllStored(local);
  return mergedCount;
}

export function formatNisNisnCombined(nis: string, nisn: string): string {
  const cleanNis = nis.trim();
  const cleanNisn = nisn.trim();
  if (!cleanNis && !cleanNisn) return '';
  if (cleanNis && cleanNisn) return `${cleanNis} / ${cleanNisn}`;
  return cleanNis || cleanNisn;
}

/**
 * Compresses and center-crops an uploaded student photo into a crisp 3:4 portrait JPEG data URL.
 */
export async function resizePhotoTo3x4DataUrl(file: File): Promise<string> {
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('Ukuran file foto maksimal 6 MB.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File foto tidak dapat dibaca.'));
      el.src = objectUrl;
    });

    const targetW = 240;
    const targetH = 320;
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);

    const imgRatio = img.width / Math.max(1, img.height);
    const targetRatio = targetW / targetH;
    let sx = 0;
    let sy = 0;
    let sw = img.width;
    let sh = img.height;

    if (imgRatio > targetRatio) {
      sw = Math.round(img.height * targetRatio);
      sx = Math.round((img.width - sw) / 2);
    } else if (imgRatio < targetRatio) {
      sh = Math.round(img.width / targetRatio);
      sy = Math.round((img.height - sh) * 0.25);
    }

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
    const quality = 0.78;
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length > 46000) {
      return canvas.toDataURL('image/jpeg', 0.62);
    }
    return out;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
