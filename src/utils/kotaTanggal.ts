const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

const MONTH_INDEX_BY_NAME: Record<string, number> = {
  januari: 0,
  februari: 1,
  maret: 2,
  april: 3,
  mei: 4,
  juni: 5,
  juli: 6,
  agustus: 7,
  september: 8,
  oktober: 9,
  november: 10,
  desember: 11,
  // Common abbreviations / English aliases
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  agu: 7,
  agt: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  okt: 9,
  nov: 10,
  dec: 11,
  des: 11,
};

const STORAGE_KEY = 'raporsas_kota_tanggal_override_v1';

export function formatKotaTanggal(city: string, isoDate: string): string {
  const cleanCity = city.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    return cleanCity;
  }
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = INDONESIAN_MONTHS[monthIdx];
  if (!monthName || !Number.isFinite(day) || day < 1 || day > 31) {
    return cleanCity;
  }
  const formattedDate = `${day} ${monthName} ${year}`;
  return cleanCity ? `${cleanCity}, ${formattedDate}` : formattedDate;
}

export function parseKotaTanggal(raw?: string): { city: string; isoDate: string } {
  const value = (raw ?? '').trim();
  if (!value || value === '-') {
    return { city: 'Pasuruan', isoDate: '' };
  }
  const commaIdx = value.indexOf(',');
  const city = commaIdx >= 0 ? value.slice(0, commaIdx).trim() : '';
  const datePart = (commaIdx >= 0 ? value.slice(commaIdx + 1) : value).trim();

  const match = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(datePart);
  if (match) {
    const day = Number(match[1]);
    const monthKey = match[2].toLowerCase();
    const year = Number(match[3]);
    const monthIdx = MONTH_INDEX_BY_NAME[monthKey];
    if (
      typeof monthIdx === 'number' &&
      Number.isFinite(day) &&
      day >= 1 &&
      day <= 31 &&
      Number.isFinite(year) &&
      year >= 1900 &&
      year <= 2100
    ) {
      const mm = String(monthIdx + 1).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return { city: city || 'Pasuruan', isoDate: `${year}-${mm}-${dd}` };
    }
  }

  return { city: city || value, isoDate: '' };
}

export function loadKotaTanggalOverride(): string | null {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveKotaTanggalOverride(value: string): void {
  try {
    const trimmed = value.trim().slice(0, 80);
    if (!trimmed) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}
