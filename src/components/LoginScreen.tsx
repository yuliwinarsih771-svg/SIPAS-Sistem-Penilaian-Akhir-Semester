import { useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import campusPhoto from '../assets/images/school_campus_editorial_1797997641161.jpg';
import { auth, googleProvider, setGoogleAccessToken } from '../firebaseAuth';
import {
  AuthStatusResponse,
  bootstrapAdminAccount,
  fetchAuthStatus,
  loginWithGoogleToken,
  loginWithPassword,
} from '../services/apiClient';
import { AuthUser } from '../types/sas';
import { cacheAppBrand, CachedAppBrand, getCachedAppBrand } from '../utils/appBrand';
import {
  formatAcademicPeriodLabel,
  loadActiveSemesterPref,
  loadActiveTahunPelajaranPref,
  parseAcademicPeriodValue,
  saveActiveAcademicPeriodPref,
} from '../utils/semesterFilter';
import { AppBrandLogo } from './AppBrandLogo';

export interface SelectedAcademicPeriod {
  semester: string;
  tahunPelajaran: string;
}

interface LoginScreenProps {
  onAuthenticated: (user: AuthUser, selectedPeriod?: SelectedAcademicPeriod) => void;
}

const DEFAULT_SCHOOL_OPTIONS = ['SMA NEGERI 2 PASURUAN'];
const SEMESTER_OPTIONS = [
  { value: '', label: 'Pilih semester' },
  { value: '2026/2027 Ganjil', label: '2026/2027 Ganjil' },
  { value: '2026/2027 Genap', label: '2026/2027 Genap' },
  { value: '2025/2026 Ganjil', label: '2025/2026 Ganjil' },
  { value: '2025/2026 Genap', label: '2025/2026 Genap' },
  { value: '2024/2025 Ganjil', label: '2024/2025 Ganjil' },
  { value: '2024/2025 Genap', label: '2024/2025 Genap' },
];

export function LoginScreen({ onAuthenticated }: LoginScreenProps) {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [mode, setMode] = useState<'login' | 'setup'>('login');
  const [showResetModal, setShowResetModal] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [selectedSchool, setSelectedSchool] = useState(DEFAULT_SCHOOL_OPTIONS[0]);
  const [selectedSemester, setSelectedSemester] = useState(() => {
    const savedSem = loadActiveSemesterPref();
    const savedYear = loadActiveTahunPelajaranPref();
    if (savedSem && savedYear) {
      const candidate = formatAcademicPeriodLabel(savedSem, savedYear);
      if (SEMESTER_OPTIONS.some((opt) => opt.value === candidate)) {
        return candidate;
      }
    }
    return '';
  });
  const [displayName, setDisplayName] = useState('Wali Kelas / Admin');
  const [showPassword, setShowPassword] = useState(false);

  const [brand, setBrand] = useState<CachedAppBrand>(() => getCachedAppBrand());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    document.title = `${brand.appName} — Penilaian Sumatif & Cetak Laporan Siswa`;
  }, [brand.appName]);

  useEffect(() => {
    let active = true;

    fetchAuthStatus()
      .then((res) => {
        if (!active) return;
        setStatus(res);
        if (res.appName || res.appLogoUrl !== undefined || res.appLogoPreset || res.appLogoColor) {
          const resolved = cacheAppBrand({
            appName: res.appName,
            appLogoUrl: res.appLogoUrl,
            appLogoPreset: res.appLogoPreset,
            appLogoColor: res.appLogoColor,
          });
          setBrand((prev) => (prev.appLogoUrl && !resolved.appLogoUrl ? prev : resolved));
        }
        if (!res.googleLoginAvailable && !res.adminClaimed && !res.envPasscodeActive) {
          setMode('setup');
          setUsername('admin');
        }
      })
      .catch(() => {
        if (!active) return;
        setStatus({ adminClaimed: true, envPasscodeActive: false, googleLoginAvailable: true });
      });

    import('../services/firestoreDb')
      .then(({ fetchPublicBrandingFirestore }) => fetchPublicBrandingFirestore())
      .then((cloudBrand) => {
        if (!active || !cloudBrand) return;
        const resolved = cacheAppBrand(cloudBrand);
        setBrand(resolved);
      })
      .catch(() => {
        // Ignore offline/transient public branding fetch failure
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!showResetModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowResetModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showResetModal]);

  function resolveChosenPeriod(): SelectedAcademicPeriod | undefined {
    const parsed = parseAcademicPeriodValue(selectedSemester);
    if (parsed) {
      saveActiveAcademicPeriodPref(parsed.semester, parsed.tahunPelajaran);
      return parsed;
    }
    return undefined;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      const chosenPeriod = resolveChosenPeriod();
      if (mode === 'setup') {
        const res = await bootstrapAdminAccount({
          username: username.trim().toLowerCase(),
          password,
          displayName: displayName.trim() || 'Admin / Wali Kelas',
        });
        onAuthenticated({ ...res.user, authProvider: 'server' }, chosenPeriod);
      } else {
        const res = await loginWithPassword(username.trim().toLowerCase(), password);
        onAuthenticated({ ...res.user, authProvider: 'server' }, chosenPeriod);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleCloudLogin() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
      setGoogleAccessToken(oauthCred?.accessToken ?? null);

      const email = cred.user.email?.trim().toLowerCase() ?? '';
      const { resolveFirebaseAuthUser } = await import('../services/firestoreDb');
      const resolved = await resolveFirebaseAuthUser(
        email,
        cred.user.uid,
        cred.user.displayName
      );

      if (!resolved) {
        setGoogleAccessToken(null);
        await signOut(auth).catch(() => {});
        setErrorMsg(
          `Email ${email || 'Google Anda'} belum terdaftar di database Cloud. Minta Admin Utama mendaftarkan email Anda pada menu Akun Guru Mapel, Akun Wali Kelas, atau Akses Multi-Admin di Pengaturan.`
        );
        return;
      }

      if (resolved.role === 'admin') {
        const idToken = await cred.user.getIdToken();
        await loginWithGoogleToken(idToken).catch(() => null);
      }

      const chosenPeriod = resolveChosenPeriod();
      onAuthenticated(resolved, chosenPeriod);
    } catch (err) {
      setGoogleAccessToken(null);
      await signOut(auth).catch(() => {});
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Jendela login Google ditutup sebelum selesai.');
      } else if (msg.includes('auth/unauthorized-domain')) {
        setErrorMsg(
          `Domain ${window.location.hostname} belum didaftarkan di Firebase Authentication (Authorized domains). Tambahkan domain ini di Firebase Console > Authentication > Settings > Authorized domains.`
        );
      } else if (msg.includes('auth/popup-blocked')) {
        setErrorMsg('Popup login diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  const canSetupAdmin =
    Boolean(status) &&
    !status?.googleLoginAvailable &&
    !status?.adminClaimed &&
    !status?.envPasscodeActive;

  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-screen bg-white text-slate-900 grid lg:grid-cols-12 items-stretch">
      {/* Left Panel: Editorial School Architectural Showcase */}
      <aside className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between overflow-hidden bg-slate-900 text-white p-10 xl:p-14">
        {!imgFailed ? (
          <img
            src={campusPhoto}
            alt="Koridor perpustakaan dan taman sekolah di pagi hari"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950"
          />
        )}

        {/* Measured contrast scrim for crisp AA+ legibility */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/40"
        />

        {/* Top brand lockup */}
        <div className="relative z-10 flex items-center gap-3">
          <AppBrandLogo
            appName={brand.appName}
            logoUrl={brand.appLogoUrl}
            logoPreset={brand.appLogoPreset}
            logoColor={brand.appLogoColor}
            size="md"
          />
          <span className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
            {brand.appName}
          </span>
        </div>

        {/* Bottom editorial anchor */}
        <div className="relative z-10 max-w-xl space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium tracking-wide text-slate-200/90">
              {selectedSchool} <span aria-hidden="true" className="mx-1.5">·</span> Portal Penilaian Akademik
            </p>
            <h2
              className="font-display text-3xl xl:text-4xl font-semibold leading-[1.16] tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Kelola Penilaian dan Cetak Rapor Lebih Teratur.
            </h2>
            <p className="text-sm xl:text-[15px] leading-relaxed text-slate-200/90 max-w-lg">
              Satu ruang kerja terpadu untuk rekap nilai sumatif, laporan akhir semester, dan cetak
              format resmi sekolah dengan ukuran presisi.
            </p>
          </div>

          <div className="pt-5 border-t border-white/20 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-slate-100/90">
            <span>Sumatif &amp; Rapor Akhir</span>
            <span aria-hidden="true" className="text-white/35">·</span>
            <span>Format Kelas X (2 Hal)</span>
            <span aria-hidden="true" className="text-white/35">·</span>
            <span>Cetak Langsung A4 / F4</span>
          </div>
        </div>
      </aside>

      {/* Right Panel: Crisp Minimal Authentication Canvas */}
      <main className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between bg-white px-6 py-8 sm:px-12 sm:py-10 lg:px-14 xl:px-16 min-h-screen">
        {/* Mobile-only Brand Header */}
        <div className="flex lg:hidden items-center gap-2.5">
          <AppBrandLogo
            appName={brand.appName}
            logoUrl={brand.appLogoUrl}
            logoPreset={brand.appLogoPreset}
            logoColor={brand.appLogoColor}
            size="sm"
          />
          <span className="font-display text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            {brand.appName}
          </span>
        </div>

        {/* Centered Form Column */}
        <div className="w-full max-w-[400px] mx-auto my-auto py-8 space-y-6">
          {/* Heading */}
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl sm:text-[28px] font-semibold tracking-tight text-slate-900 leading-tight">
              {mode === 'setup' ? 'Pengaturan Admin Awal' : 'Masuk ke Aplikasi'}
            </h1>
            <p className="text-sm text-slate-500 leading-relaxed">
              {mode === 'setup'
                ? 'Buat akun admin pertama untuk mulai mengelola data rapor sekolah.'
                : 'Gunakan akun Google terdaftar atau username sekolah Anda.'}
            </p>
          </div>

          {/* First-time setup switcher (only when server has no admin & no Google login) */}
          {canSetupAdmin && (
            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setMode('setup');
                  setErrorMsg(null);
                }}
                className={`min-h-[38px] text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'setup'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Buat Admin Lokal
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                }}
                className={`min-h-[38px] text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Masuk Username
              </button>
            </div>
          )}

          {/* Error Alert */}
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 text-xs leading-relaxed text-red-800 bg-red-50 border border-red-200 rounded-lg"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Prominent Google Cloud Sign-In */}
          {mode === 'login' && (
            <>
              <button
                type="button"
                onClick={handleGoogleCloudLogin}
                disabled={loading}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-500 shrink-0" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                )}
                {loading ? 'Menghubungkan...' : 'Lanjutkan dengan Google'}
              </button>

              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
                <span className="whitespace-nowrap">atau masuk dengan username</span>
                <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
              </div>
            </>
          )}

          {/* Username & Password Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'setup' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-displayname"
                  className="block text-xs font-medium text-slate-700"
                >
                  Nama Tampilan
                </label>
                <input
                  id="login-displayname"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Contoh: Wali Kelas / Admin"
                  className="w-full min-h-[44px] px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-xs font-medium text-slate-700"
              >
                Username
              </label>
              <input
                id="login-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Masukkan username akun"
                className="w-full min-h-[44px] px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => setShowResetModal(true)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
                  >
                    Lupa password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={mode === 'setup' ? 6 : 1}
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'setup' ? 'Minimal 6 karakter' : 'Masukkan kata sandi'}
                  className="w-full min-h-[44px] pl-3.5 pr-11 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  className="absolute right-0 top-0 bottom-0 w-11 flex items-center justify-center text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                >
                  {showPassword ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-school"
                  className="block text-xs font-medium text-slate-700"
                >
                  Sekolah
                </label>
                <div className="relative">
                  <select
                    id="login-school"
                    value={selectedSchool}
                    onChange={(e) => setSelectedSchool(e.target.value)}
                    className="w-full min-h-[44px] pl-3.5 pr-9 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg appearance-none focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors truncate"
                  >
                    {DEFAULT_SCHOOL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-semester"
                  className="block text-xs font-medium text-slate-700"
                >
                  Semester
                </label>
                <div className="relative">
                  <select
                    id="login-semester"
                    value={selectedSemester}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedSemester(val);
                      const parsed = parseAcademicPeriodValue(val);
                      if (parsed) {
                        saveActiveAcademicPeriodPref(parsed.semester, parsed.tahunPelajaran);
                      }
                    }}
                    className="w-full min-h-[44px] pl-3.5 pr-9 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg appearance-none focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors tabular-nums truncate"
                  >
                    {SEMESTER_OPTIONS.map((opt) => (
                      <option key={opt.value || 'empty'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[46px] mt-1 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/30 rounded-lg disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {mode === 'setup' ? (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  {loading ? 'Menyimpan...' : 'Simpan & Masuk sebagai Admin'}
                </>
              ) : (
                <>
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Memeriksa...
                    </>
                  ) : (
                    <>
                      Masuk
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </>
              )}
            </button>
          </form>

          {mode === 'login' && (
            <p className="text-xs text-slate-500 leading-relaxed">
              Admin, Guru Mapel, Wali Kelas, dan Akun Input Rapor yang emailnya sudah terdaftar
              dapat masuk melalui Google untuk sinkronisasi otomatis antar perangkat.
            </p>
          )}
        </div>

        {/* Quiet Footer */}
        <footer className="text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2 pt-4">
          <span>
            &copy; <span className="tabular-nums">{currentYear}</span> {brand.appName}
          </span>
          <span>Akses pendidik &amp; admin sekolah</span>
        </footer>
      </main>

      {/* Modal: Reset Password */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reset-title"
        >
          <div
            className="fixed inset-0"
            onClick={() => setShowResetModal(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <h2 id="modal-reset-title" className="font-display text-sm font-semibold text-slate-900">
                Reset Password Akun
              </h2>
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                aria-label="Tutup informasi reset password"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-sm text-slate-600 leading-relaxed">
              <p>
                Password untuk akun <strong className="text-slate-900">Guru Mapel</strong>,{' '}
                <strong className="text-slate-900">Wali Kelas</strong>, dan{' '}
                <strong className="text-slate-900">Akun Input Rapor</strong> dikelola langsung oleh
                Admin sekolah demi keamanan data nilai siswa.
              </p>
              <p>
                Silakan hubungi Admin Utama untuk membuat ulang password akun Anda, atau gunakan
                tombol <strong className="text-slate-900">Lanjutkan dengan Google</strong> apabila
                email Google Anda sudah didaftarkan oleh Admin.
              </p>
              <div className="pt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowResetModal(false)}
                  className="min-h-[40px] px-5 text-sm font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
                >
                  Mengerti
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
