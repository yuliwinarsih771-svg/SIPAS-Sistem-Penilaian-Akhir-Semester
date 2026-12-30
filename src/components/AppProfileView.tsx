import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  Link2,
  RotateCcw,
  Save,
  Settings,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { AppLogoColor, AppLogoPreset, AuthUser, SchoolConfig } from '../types/sas';
import {
  DEFAULT_APP_NAME,
  DEFAULT_LOGO_COLOR,
  DEFAULT_LOGO_PRESET,
  getAppName,
  sanitizeAppLogoColor,
  sanitizeAppLogoPreset,
  sanitizeAppLogoUrl,
} from '../constants/defaultData';
import {
  APP_LOGO_COLOR_OPTIONS,
  APP_LOGO_PRESET_OPTIONS,
  AppBrandLogo,
} from './AppBrandLogo';

interface AppProfileViewProps {
  school: SchoolConfig;
  authUser: AuthUser;
  onSaveSchoolNow: (school: SchoolConfig) => Promise<void>;
  onUploadLogo: (pngDataUrl: string) => Promise<string>;
  onClearUploadedLogo: () => Promise<void>;
  onOpenSettings: () => void;
}

async function resizeImageToPngDataUrl(file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Ukuran file gambar maksimal 5 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File gambar tidak dapat dibaca.'));
      el.src = objectUrl;
    });

    const drawToCanvas = (size: number): HTMLCanvasElement => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser tidak mendukung pemrosesan gambar.');
      }
      ctx.clearRect(0, 0, size, size);
      const scale = Math.min(size / Math.max(1, img.width), size / Math.max(1, img.height));
      const drawWidth = Math.round(img.width * scale);
      const drawHeight = Math.round(img.height * scale);
      const dx = Math.round((size - drawWidth) / 2);
      const dy = Math.round((size - drawHeight) / 2);
      ctx.drawImage(img, dx, dy, drawWidth, drawHeight);
      return canvas;
    };

    const canvas256 = drawToCanvas(256);
    const png256 = canvas256.toDataURL('image/png');
    if (png256.length <= 190000) return png256;

    const webp256 = canvas256.toDataURL('image/webp', 0.85);
    if (webp256.startsWith('data:image/webp;base64,') && webp256.length <= 190000) {
      return webp256;
    }

    const canvas192 = drawToCanvas(192);
    const png192 = canvas192.toDataURL('image/png');
    if (png192.length <= 190000) return png192;

    return canvas192.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AppProfileView({
  school,
  authUser,
  onSaveSchoolNow,
  onUploadLogo,
  onClearUploadedLogo,
  onOpenSettings,
}: AppProfileViewProps) {
  const savedAppName = getAppName(school.appName);
  const savedLogoUrl = sanitizeAppLogoUrl(school.appLogoUrl);
  const savedLogoPreset = sanitizeAppLogoPreset(school.appLogoPreset);
  const savedLogoColor = sanitizeAppLogoColor(school.appLogoColor);

  const [draftName, setDraftName] = useState(savedAppName);
  const [draftLogoUrl, setDraftLogoUrl] = useState(savedLogoUrl);
  const [draftPreset, setDraftPreset] = useState<AppLogoPreset>(savedLogoPreset);
  const [draftColor, setDraftColor] = useState<AppLogoColor>(savedLogoColor);

  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftName(savedAppName);
    setDraftLogoUrl(savedLogoUrl);
    setDraftPreset(savedLogoPreset);
    setDraftColor(savedLogoColor);
  }, [savedAppName, savedLogoUrl, savedLogoPreset, savedLogoColor]);

  const previewName = draftName.trim() || DEFAULT_APP_NAME;

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = draftName.trim();
    if (!trimmedName) {
      setErrorMsg('Nama aplikasi tidak boleh kosong.');
      return;
    }
    const rawUrl = draftLogoUrl.trim();
    if (rawUrl && !sanitizeAppLogoUrl(rawUrl)) {
      setErrorMsg('URL logo harus dimulai dengan https:// atau gunakan unggah file logo.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await onSaveSchoolNow({
        ...school,
        appName: trimmedName.slice(0, 60),
        appLogoUrl: sanitizeAppLogoUrl(rawUrl),
        appLogoPreset: draftPreset,
        appLogoColor: draftColor,
      });
      setFeedback('Profil nama aplikasi dan logo berhasil disimpan.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan profil aplikasi.');
    } finally {
      setSaving(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingLogo(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const pngDataUrl = await resizeImageToPngDataUrl(file);
      const uploadedUrl = await onUploadLogo(pngDataUrl);
      setDraftLogoUrl(uploadedUrl);
      setFeedback('Logo gambar berhasil diunggah dan diterapkan ke seluruh aplikasi.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah logo.');
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleUseIconOnly() {
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await onClearUploadedLogo();
      setDraftLogoUrl('');
      setFeedback('Logo gambar dihapus. Aplikasi sekarang menggunakan ikon bawaan.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus logo gambar.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetDefaultBrand() {
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await onClearUploadedLogo();
      await onSaveSchoolNow({
        ...school,
        appName: DEFAULT_APP_NAME,
        appLogoUrl: '',
        appLogoPreset: DEFAULT_LOGO_PRESET,
        appLogoColor: DEFAULT_LOGO_COLOR,
      });
      setDraftName(DEFAULT_APP_NAME);
      setDraftLogoUrl('');
      setDraftPreset(DEFAULT_LOGO_PRESET);
      setDraftColor(DEFAULT_LOGO_COLOR);
      setFeedback(`Nama aplikasi dan logo dikembalikan ke bawaan (${DEFAULT_APP_NAME}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mereset profil aplikasi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Brand Preview */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Pratinjau Identitas Aplikasi</h2>
            <p className="text-xs text-slate-500">
              Tampilan nama dan logo pada bilah sisi, halaman masuk, serta portal Guru Mapel &amp;
              Wali Kelas.
            </p>
          </div>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Aktif: <strong className="text-slate-900">{savedAppName}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md flex items-center gap-3.5">
            <AppBrandLogo
              appName={previewName}
              logoUrl={draftLogoUrl}
              logoPreset={draftPreset}
              logoColor={draftColor}
              size="lg"
            />
            <div className="min-w-0">
              <p className="font-display font-bold text-lg text-slate-900 truncate">{previewName}</p>
              <p className="text-xs text-slate-500 truncate">{school.namaSekolah}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Tampilan Header &amp; Halaman Login</p>
            </div>
          </div>

          <div className="p-4 bg-white border border-slate-200 rounded-md flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {authUser.displayName}
                </p>
                <p className="text-[11px] font-mono-num text-slate-500 truncate">
                  {authUser.email ?? `@${authUser.username}`}
                </p>
                <p className="text-[11px] text-slate-400">
                  Admin Utama · Kelas {school.kelas} · {school.tahunPelajaran}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              Data Sekolah
            </button>
          </div>
        </div>
      </div>

      {/* Main Profile Edit Form */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-6"
      >
        {/* App Name */}
        <div className="space-y-2">
          <label htmlFor="profile-app-name" className="block text-xs font-semibold text-slate-800">
            Nama Aplikasi
          </label>
          <input
            id="profile-app-name"
            type="text"
            required
            maxLength={60}
            value={draftName}
            onChange={(e) => {
              setDraftName(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            placeholder={`Contoh: E-Rapor SMAN 2 atau ${DEFAULT_APP_NAME}`}
            className="w-full max-w-xl px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
          />
          <p className="text-[11px] text-slate-500">
            Maksimal 60 karakter. Nama ini langsung tampil di semua halaman dan judul tab browser.
          </p>
        </div>

        <hr className="border-slate-100" />

        {/* Upload or URL Logo */}
        <div className="space-y-4">
          <div>
            <h3 className="text-xs font-semibold text-slate-800">Logo Aplikasi / Sekolah</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Unggah gambar logo (PNG/JPG/WebP/SVG), tempel URL logo HTTPS, atau pilih ikon bawaan
              di bawah.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingLogo || saving}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              {uploadingLogo ? 'Mengunggah Logo...' : 'Unggah File Logo'}
            </button>

            {draftLogoUrl && (
              <button
                type="button"
                disabled={uploadingLogo || saving}
                onClick={handleUseIconOnly}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Logo Gambar (Pakai Ikon)
              </button>
            )}
          </div>

          <div className="max-w-xl space-y-1.5">
            <label htmlFor="profile-logo-url" className="block text-xs font-medium text-slate-600">
              Atau URL Logo Eksternal (HTTPS)
            </label>
            <div className="relative">
              <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="profile-logo-url"
                type="text"
                maxLength={300}
                value={draftLogoUrl}
                onChange={(e) => {
                  setDraftLogoUrl(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="https://sekolah.sch.id/logo.png (kosongkan untuk pakai ikon bawaan)"
                className="w-full pl-8 pr-3 py-2 text-xs font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
          </div>
        </div>

        <hr className="border-slate-100" />

        {/* Icon & Color Fallback Picker */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-800">
              Pilih Ikon Bawaan {draftLogoUrl ? '(Cadangan jika gambar gagal dimuat)' : ''}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {APP_LOGO_PRESET_OPTIONS.map((opt) => {
                const Icon = opt.Icon;
                const active = draftPreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDraftPreset(opt.id)}
                    className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border text-left transition-colors ${
                      active
                        ? 'border-blue-800 bg-blue-50 text-blue-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-800">Warna Latar Ikon</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {APP_LOGO_COLOR_OPTIONS.map((c) => {
                const active = draftColor === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setDraftColor(c.id)}
                    className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border text-left transition-colors ${
                      active
                        ? 'border-blue-800 bg-blue-50 text-blue-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`w-3.5 h-3.5 rounded-sm ${c.swatchClass} shrink-0`} />
                    <span className="truncate">{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md">
            {errorMsg}
          </div>
        )}

        {feedback && (
          <div className="flex items-center gap-2 p-3 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={saving || uploadingLogo}
            onClick={handleResetDefaultBrand}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Kembalikan ke {DEFAULT_APP_NAME}
          </button>

          <button
            type="submit"
            disabled={saving || uploadingLogo}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Menyimpan...' : 'Simpan Profil Aplikasi'}
          </button>
        </div>
      </form>
    </div>
  );
}
