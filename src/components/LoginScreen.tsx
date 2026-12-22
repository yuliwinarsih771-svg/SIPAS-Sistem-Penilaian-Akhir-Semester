import { useEffect, useRef, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  BookOpen,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  X,
} from 'lucide-react';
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
import { AppBrandLogo } from './AppBrandLogo';

interface LoginScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

const DEFAULT_SCHOOL_OPTIONS = ['SMA NEGERI 2 PASURUAN'];
const SEMESTER_OPTIONS = [
  { value: '', label: 'Pilih Semester' },
  { value: '2025/2026 Ganjil', label: '2025/2026 Ganjil' },
  { value: '2025/2026 Genap', label: '2025/2026 Genap' },
  { value: '2024/2025 Ganjil', label: '2024/2025 Ganjil' },
  { value: '2024/2025 Genap', label: '2024/2025 Genap' },
];

export function LoginScreen({ onAuthenticated }: LoginScreenProps) {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [mode, setMode] = useState<'login' | 'setup'>('login');
  const [activeModal, setActiveModal] = useState<'panduan' | 'reset' | null>(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [selectedSchool, setSelectedSchool] = useState(DEFAULT_SCHOOL_OPTIONS[0]);
  const [selectedSemester, setSelectedSemester] = useState('');
  const [displayName, setDisplayName] = useState('Wali Kelas / Admin');
  const [showPassword, setShowPassword] = useState(false);

  const [brand, setBrand] = useState<CachedAppBrand>(() => getCachedAppBrand());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const usernameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = `${brand.appName} — Penilaian Sumatif & Cetak Laporan Siswa`;
  }, [brand.appName]);

  useEffect(() => {
    fetchAuthStatus()
      .then((res) => {
        setStatus(res);
        if (res.appName || res.appLogoUrl !== undefined || res.appLogoPreset || res.appLogoColor) {
          const resolved = cacheAppBrand({
            appName: res.appName,
            appLogoUrl: res.appLogoUrl,
            appLogoPreset: res.appLogoPreset,
            appLogoColor: res.appLogoColor,
          });
          setBrand(resolved);
        }
        if (!res.googleLoginAvailable && !res.adminClaimed && !res.envPasscodeActive) {
          setMode('setup');
          setUsername('admin');
        }
      })
      .catch(() => {
        setStatus({ adminClaimed: true, envPasscodeActive: false, googleLoginAvailable: true });
      });
  }, []);

  useEffect(() => {
    if (!activeModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      if (mode === 'setup') {
        const res = await bootstrapAdminAccount({
          username: username.trim().toLowerCase(),
          password,
          displayName: displayName.trim() || 'Admin / Wali Kelas',
        });
        onAuthenticated({ ...res.user, authProvider: 'server' });
      } else {
        const res = await loginWithPassword(username.trim().toLowerCase(), password);
        onAuthenticated({ ...res.user, authProvider: 'server' });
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

      onAuthenticated(resolved);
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

  function focusLoginForm() {
    setActiveModal(null);
    usernameInputRef.current?.focus();
    usernameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900 flex flex-col">
      {/* Top Steel-Blue Navigation Bar (Matches Uploaded Reference) */}
      <header className="w-full bg-[#6C87A4] text-white sticky top-0 z-30 shadow-xs">
        <div className="w-full px-3 sm:px-5 h-[52px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <svg
                viewBox="0 0 36 36"
                aria-hidden="true"
                className="w-8 h-8 shrink-0"
              >
                <circle cx="18" cy="18" r="17" fill="#FFFFFF" />
                <circle cx="18" cy="18" r="14.5" fill="#0B63B6" />
                <polygon
                  points="18,7 20.4,13.6 27.5,13.8 21.8,18.1 23.8,24.8 18,20.8 12.2,24.8 14.2,18.1 8.5,13.8 15.6,13.6"
                  fill="#FDE047"
                />
                <circle cx="18" cy="17.8" r="4.2" fill="#FFFFFF" />
                <path
                  d="M12.5 23.5c1.8-1.4 9.2-1.4 11 0"
                  stroke="#FFFFFF"
                  strokeWidth="1.6"
                  fill="none"
                  strokeLinecap="round"
                />
              </svg>
              <div className="leading-tight min-w-0 hidden sm:block">
                <p className="text-[13px] font-bold tracking-tight text-white whitespace-nowrap">
                  Kemendikdasmen
                </p>
                <p className="text-[10px] text-white/90 whitespace-nowrap">
                  Direktorat Sekolah Menengah Atas
                </p>
              </div>
            </div>

            <div className="hidden sm:block w-px h-6 bg-white/25 shrink-0" aria-hidden="true" />

            <div className="flex items-center gap-2 min-w-0">
              <AppBrandLogo
                appName={brand.appName}
                logoUrl={brand.appLogoUrl}
                logoPreset={brand.appLogoPreset}
                logoColor={brand.appLogoColor}
                size="sm"
              />
              <span className="text-sm font-bold text-white truncate whitespace-nowrap">
                {brand.appName}
              </span>
            </div>
          </div>

          <nav
            aria-label="Menu halaman masuk"
            className="flex items-center gap-3 sm:gap-5 text-xs font-semibold shrink-0"
          >
            <button
              type="button"
              onClick={focusLoginForm}
              className="inline-flex items-center gap-1.5 text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Masuk</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('panduan')}
              className="inline-flex items-center gap-1.5 text-[#FDE047] hover:text-yellow-200 hover:underline underline-offset-4 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Panduan Aplikasi</span>
              <span className="sm:hidden">Panduan</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('reset')}
              className="inline-flex items-center gap-1.5 text-[#FDE047] hover:text-yellow-200 hover:underline underline-offset-4 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Reset Password</span>
              <span className="md:hidden">Reset</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Split-Screen Layout (Matches Reference Banner + White Right Login Card) */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left Official Banner Panel — exact SVG crop of the uploaded reference artwork (excludes top bar & right form) */}
        <section
          aria-label="Banner Aplikasi e-Rapor SMA"
          className="lg:col-span-8 bg-white flex flex-col justify-between relative overflow-hidden border-b lg:border-b-0 lg:border-r border-slate-200"
        >
          <div className="flex-1 flex items-end justify-center bg-white w-full">
            <svg
              viewBox="0 60 1278 717"
              preserveAspectRatio="xMidYMax meet"
              role="img"
              aria-label="Kemendikdasmen Direktorat Sekolah Menengah Atas — Aplikasi e-Rapor SMA"
              className="w-full h-auto max-h-[calc(100vh-76px)] block"
            >
              <image
                href="/assets/aistudio/login_e36daf74.jpg"
                x="0"
                y="0"
                width="1910"
                height="777"
              />
            </svg>
          </div>
          {/* Bottom slate-green accent bar filling taller desktop monitors seamlessly */}
          <div className="h-3 lg:h-6 bg-[#64736C] w-full shrink-0" aria-hidden="true" />
        </section>

        {/* Right Clean Login Panel */}
        <section className="lg:col-span-4 bg-white flex flex-col justify-start lg:justify-center p-4 sm:p-6 lg:p-5">
          <div className="w-full max-w-[460px] mx-auto bg-white border border-slate-200 rounded-md shadow-2xs p-5 sm:p-6 space-y-5">
            {/* Header Title */}
            <div className="space-y-2.5 text-center">
              <div className="inline-flex items-center justify-center gap-2 text-slate-800">
                {mode === 'setup' ? (
                  <ShieldCheck className="w-5 h-5 text-[#6C87A4]" />
                ) : (
                  <LogIn className="w-5 h-5 text-slate-700" />
                )}
                <h1 className="font-display text-lg font-bold tracking-wide uppercase">
                  {mode === 'setup' ? 'Pengaturan Admin' : 'Masuk'}
                </h1>
              </div>

              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
                <span className="whitespace-nowrap">
                  {mode === 'setup'
                    ? 'Buat Akun Admin Untuk Memulai'
                    : 'Silahkan Masuk Untuk Memulai Aplikasi'}
                </span>
                <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
              </div>
            </div>

            {/* First-time setup switcher (only when server has no admin & no Google login) */}
            {canSetupAdmin && (
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-sm">
                <button
                  type="button"
                  onClick={() => {
                    setMode('setup');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[36px] text-xs font-medium rounded-sm transition-colors ${
                    mode === 'setup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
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
                  className={`min-h-[36px] text-xs font-medium rounded-sm transition-colors ${
                    mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Masuk Username
                </button>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="p-3 text-xs leading-relaxed text-red-700 bg-red-50 border border-red-200 rounded-sm"
              >
                {errorMsg}
              </div>
            )}

            {/* Login Form — Inline Gray-Labeled Input Groups Matching Reference */}
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === 'setup' && (
                <div className="flex items-stretch border border-slate-300 rounded-sm overflow-hidden focus-within:border-[#6C87A4] focus-within:ring-1 focus-within:ring-[#6C87A4]">
                  <label
                    htmlFor="login-displayname"
                    className="w-[96px] shrink-0 bg-[#ECEFF3] border-r border-slate-300 px-3 flex items-center text-xs font-medium text-slate-700"
                  >
                    Nama
                  </label>
                  <input
                    id="login-displayname"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Contoh: Wali Kelas / Admin"
                    className="flex-1 min-w-0 min-h-[42px] px-3 text-sm text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-stretch border border-slate-300 rounded-sm overflow-hidden focus-within:border-[#6C87A4] focus-within:ring-1 focus-within:ring-[#6C87A4]">
                <label
                  htmlFor="login-username"
                  className="w-[96px] shrink-0 bg-[#ECEFF3] border-r border-slate-300 px-3 flex items-center text-xs font-medium text-slate-700"
                >
                  Username
                </label>
                <input
                  ref={usernameInputRef}
                  id="login-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Isi dengan pengguna"
                  className="flex-1 min-w-0 min-h-[42px] px-3 text-sm text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none"
                />
              </div>

              <div className="flex items-stretch border border-slate-300 rounded-sm overflow-hidden focus-within:border-[#6C87A4] focus-within:ring-1 focus-within:ring-[#6C87A4]">
                <label
                  htmlFor="login-password"
                  className="w-[96px] shrink-0 bg-[#ECEFF3] border-r border-slate-300 px-3 flex items-center text-xs font-medium text-slate-700"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={mode === 'setup' ? 6 : 1}
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'setup' ? 'Minimal 6 karakter' : 'Ketikkan Kata Sandi'}
                  className="flex-1 min-w-0 min-h-[42px] px-3 text-sm text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  className="w-[42px] shrink-0 bg-[#6C87A4] hover:bg-[#5B7591] text-white flex items-center justify-center transition-colors"
                >
                  {showPassword ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-stretch border border-slate-300 rounded-sm overflow-hidden focus-within:border-[#6C87A4] focus-within:ring-1 focus-within:ring-[#6C87A4]">
                <label
                  htmlFor="login-school"
                  className="w-[96px] shrink-0 bg-[#ECEFF3] border-r border-slate-300 px-3 flex items-center text-xs font-medium text-slate-700"
                >
                  Sekolah :
                </label>
                <div className="relative flex-1 min-w-0">
                  <select
                    id="login-school"
                    value={selectedSchool}
                    onChange={(e) => setSelectedSchool(e.target.value)}
                    className="w-full min-h-[42px] pl-3 pr-8 text-xs sm:text-sm font-medium text-slate-900 bg-white appearance-none focus:outline-none truncate"
                  >
                    {DEFAULT_SCHOOL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-500 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="flex items-stretch border border-slate-300 rounded-sm overflow-hidden focus-within:border-[#6C87A4] focus-within:ring-1 focus-within:ring-[#6C87A4]">
                <label
                  htmlFor="login-semester"
                  className="w-[96px] shrink-0 bg-[#ECEFF3] border-r border-slate-300 px-3 flex items-center text-xs font-medium text-slate-700"
                >
                  Semester
                </label>
                <div className="relative flex-1 min-w-0">
                  <select
                    id="login-semester"
                    value={selectedSemester}
                    onChange={(e) => setSelectedSemester(e.target.value)}
                    className="w-full min-h-[42px] pl-3 pr-8 text-xs sm:text-sm font-medium text-slate-900 bg-white appearance-none focus:outline-none truncate"
                  >
                    {SEMESTER_OPTIONS.map((opt) => (
                      <option key={opt.value || 'empty'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-500 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="flex justify-end pt-0.5">
                <button
                  type="button"
                  onClick={() => setActiveModal('reset')}
                  className="text-xs font-medium text-[#2563EB] hover:underline underline-offset-2"
                >
                  Lupa Password ?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-[#6C87A4] hover:bg-[#5B7591] rounded-sm disabled:opacity-60 transition-colors cursor-pointer"
              >
                {mode === 'setup' ? (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    {loading ? 'Menyimpan...' : 'Simpan & Masuk sebagai Admin'}
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    {loading ? 'Memeriksa...' : 'Masuk'}
                  </>
                )}
              </button>
            </form>

            {/* Footer Hairline Caption */}
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
              <span className="whitespace-nowrap">Isi User &amp; Password dengan benar</span>
              <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
            </div>

            {/* Real Google Cloud Login Option */}
            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={handleGoogleCloudLogin}
                disabled={loading}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2.5 px-4 text-xs sm:text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-sm hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
              >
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
                {loading ? 'Menghubungkan...' : 'Masuk via Google (Database Cloud)'}
              </button>
              <p className="text-[11px] text-center text-slate-500 leading-relaxed">
                Admin, Guru Mapel, Wali Kelas, dan Akun Input Rapor yang emailnya sudah terdaftar
                dapat langsung masuk menggunakan Google untuk sinkronisasi otomatis antar perangkat.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Modal: Panduan Aplikasi */}
      {activeModal === 'panduan' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-panduan-title"
        >
          <div
            className="fixed inset-0"
            onClick={() => setActiveModal(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md bg-white border border-slate-200 rounded-md shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#6C87A4] text-white flex items-center justify-between gap-3">
              <h2 id="modal-panduan-title" className="text-sm font-bold">
                Panduan Login Aplikasi
              </h2>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                aria-label="Tutup panduan"
                className="w-8 h-8 rounded flex items-center justify-center hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700 leading-relaxed">
              <div>
                <p className="font-semibold text-slate-900">1. Admin &amp; Akun Google Terdaftar</p>
                <p>
                  Klik tombol <strong>Masuk via Google</strong> agar langsung terhubung ke 1
                  database Cloud sekolah di semua perangkat.
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-900">
                  2. Guru Mapel, Wali Kelas, &amp; Akun Input Rapor
                </p>
                <p>
                  Masukkan <strong>Username</strong> dan <strong>Password</strong> yang diberikan
                  oleh Admin sekolah, lalu klik tombol <strong>Masuk</strong>.
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-900">
                  3. Sinkronisasi Akun Personal (Tanpa Google)
                </p>
                <p>
                  Setelah menginput nilai melalui akun Username Login, gunakan fitur{' '}
                  <strong>Salin Kode Sinkron</strong> atau <strong>Unduh Paket (.json)</strong> di
                  dalam portal untuk dikirim ke Admin.
                </p>
              </div>
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="min-h-[38px] px-4 rounded-sm bg-[#6C87A4] hover:bg-[#5B7591] text-white font-semibold"
                >
                  Mengerti
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Reset Password */}
      {activeModal === 'reset' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reset-title"
        >
          <div
            className="fixed inset-0"
            onClick={() => setActiveModal(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md bg-white border border-slate-200 rounded-md shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#6C87A4] text-white flex items-center justify-between gap-3">
              <h2 id="modal-reset-title" className="text-sm font-bold">
                Reset Password Akun
              </h2>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                aria-label="Tutup informasi reset password"
                className="w-8 h-8 rounded flex items-center justify-center hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700 leading-relaxed">
              <p>
                Password untuk akun <strong>Guru Mapel</strong>, <strong>Wali Kelas</strong>, dan{' '}
                <strong>Akun Input Rapor</strong> dikelola langsung oleh Admin sekolah demi keamanan
                data nilai siswa.
              </p>
              <p>
                Silakan hubungi Admin Utama untuk membuat ulang password akun Anda, atau gunakan
                tombol <strong>Masuk via Google</strong> apabila email Google Anda sudah didaftarkan
                oleh Admin.
              </p>
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="min-h-[38px] px-4 rounded-sm bg-[#6C87A4] hover:bg-[#5B7591] text-white font-semibold"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
