import { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  FileSpreadsheet,
  GraduationCap,
  School,
  ShieldCheck,
} from 'lucide-react';
import { AppLogoColor, AppLogoPreset } from '../types/sas';
import {
  DEFAULT_APP_NAME,
  sanitizeAppLogoColor,
  sanitizeAppLogoPreset,
  sanitizeAppLogoUrl,
} from '../constants/defaultData';

export const APP_LOGO_PRESET_OPTIONS: Array<{
  id: AppLogoPreset;
  label: string;
  Icon: typeof FileSpreadsheet;
}> = [
  { id: 'spreadsheet', label: 'Laporan / Rapor', Icon: FileSpreadsheet },
  { id: 'graduation', label: 'Akademik', Icon: GraduationCap },
  { id: 'book', label: 'Pustaka / Mapel', Icon: BookOpen },
  { id: 'award', label: 'Prestasi', Icon: Award },
  { id: 'school', label: 'Sekolah', Icon: School },
  { id: 'shield', label: 'Resmi / Verifikasi', Icon: ShieldCheck },
];

export const APP_LOGO_COLOR_OPTIONS: Array<{
  id: AppLogoColor;
  label: string;
  bgClass: string;
  swatchClass: string;
}> = [
  { id: 'blue', label: 'Biru Pendidikan', bgClass: 'bg-blue-800', swatchClass: 'bg-blue-800' },
  { id: 'emerald', label: 'Hijau Zamrud', bgClass: 'bg-emerald-700', swatchClass: 'bg-emerald-700' },
  { id: 'indigo', label: 'Indigo', bgClass: 'bg-indigo-700', swatchClass: 'bg-indigo-700' },
  { id: 'rose', label: 'Marun', bgClass: 'bg-rose-800', swatchClass: 'bg-rose-800' },
  { id: 'slate', label: 'Arang Gelap', bgClass: 'bg-slate-900', swatchClass: 'bg-slate-900' },
  { id: 'amber', label: 'Kuning Emas', bgClass: 'bg-amber-700', swatchClass: 'bg-amber-700' },
];

interface AppBrandLogoProps {
  appName?: string;
  logoUrl?: string;
  logoPreset?: AppLogoPreset;
  logoColor?: AppLogoColor;
  size?: 'sm' | 'md' | 'lg';
}

export function AppBrandLogo({
  appName = DEFAULT_APP_NAME,
  logoUrl,
  logoPreset,
  logoColor,
  size = 'sm',
}: AppBrandLogoProps) {
  const cleanUrl = sanitizeAppLogoUrl(logoUrl);
  const preset = sanitizeAppLogoPreset(logoPreset);
  const color = sanitizeAppLogoColor(logoColor);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [cleanUrl]);

  const sizeClass =
    size === 'lg'
      ? 'w-20 h-20 rounded-2xl'
      : size === 'md'
        ? 'w-14 h-14 rounded-xl'
        : 'w-11 h-11 rounded-lg';

  const iconClass =
    size === 'lg' ? 'w-10 h-10' : size === 'md' ? 'w-7 h-7' : 'w-5 h-5';

  if (cleanUrl && !imgFailed) {
    return (
      <div
        className={`${sizeClass} bg-white border border-slate-200/80 flex items-center justify-center overflow-hidden shrink-0 shadow-xs`}
      >
        <img
          src={cleanUrl}
          alt={`Logo ${appName}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  const presetMeta =
    APP_LOGO_PRESET_OPTIONS.find((item) => item.id === preset) ?? APP_LOGO_PRESET_OPTIONS[0];
  const colorMeta =
    APP_LOGO_COLOR_OPTIONS.find((item) => item.id === color) ?? APP_LOGO_COLOR_OPTIONS[0];
  const Icon = presetMeta.Icon;

  return (
    <div
      className={`${sizeClass} ${colorMeta.bgClass} text-white flex items-center justify-center shrink-0`}
    >
      <Icon className={iconClass} />
    </div>
  );
}
