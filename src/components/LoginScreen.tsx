import { useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { Eye, EyeOff, LogIn, ShieldCheck } from 'lucide-react';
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

export function LoginScreen({ onAuthenticated }: LoginScreenProps) {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [mode, setMode] = useState<'login' | 'setup'>('login');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('Wali Kelas / Admin');
  const [showPassword, setShowPassword] = useState(false);

  const [brand, setBrand] = useState<CachedAppBrand>(() => getCachedAppBrand());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-8 space-y-6">
        <div className="flex items-center gap-3">
          <AppBrandLogo
            appName={brand.appName}
            logoUrl={brand.appLogoUrl}
            logoPreset={brand.appLogoPreset}
            logoColor={brand.appLogoColor}
            size="md"
          />
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
              {brand.appName}
            </h1>
            <p className="text-xs text-slate-500">
              Sistem Penilaian Sumatif &amp; Cetak Laporan Siswa
            </p>
          </div>
        </div>

        <div className="space-y-2.5 pb-4 border-b border-slate-100">
          <button
            type="button"
            onClick={handleGoogleCloudLogin}
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors shadow-2xs"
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
            {loading
              ? 'Menghubungkan...'
              : 'Masuk via Google (1 Database Cloud · Semua Perangkat)'}
          </button>
          <p className="text-[11px] text-center text-slate-500">
            Semua perangkat terhubung ke 1 database Firebase Cloud yang sama (Admin, Co-Admin,
            Guru Mapel, Wali Kelas, &amp; Akun Input Rapor Jadi). Cukup masuk dengan akun Google terdaftar tanpa membuat
            database baru.
          </p>
        </div>

        {canSetupAdmin && (
          <div className="inline-flex w-full p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => {
                setMode('setup');
                setErrorMsg(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
                mode === 'setup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Buat Akun Admin Lokal
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Masuk Username
            </button>
          </div>
        )}

        <div className="space-y-1">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            {mode === 'setup'
              ? 'Pengaturan Akun Admin Lokal'
              : 'Masuk Akun Guru / Wali Kelas / Input Rapor (Username & Password)'}
          </h2>
          <p className="text-xs leading-relaxed text-slate-500">
            {mode === 'setup'
              ? 'Buat username dan password Admin untuk akses server lokal.'
              : 'Guru Mata Pelajaran, Wali Kelas, & Pemegang Akun Input Rapor Jadi dapat masuk langsung menggunakan Username dan Password dari Admin. Admin & akun Google terdaftar juga dapat masuk via Google di atas.'}
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'setup' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Tampilan Admin / Wali Kelas
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Contoh: Ika Hardiana, S.Pd"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={mode === 'setup' ? 'admin' : 'Contoh: guru_mtk, wali_x7, rapor_siti, atau admin'}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={mode === 'setup' ? 6 : 1}
                autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'setup' ? 'Minimal 6 karakter' : 'Masukkan password'}
                className="w-full px-3 py-2 pr-10 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 transition-colors"
          >
            {mode === 'setup' ? (
              <>
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'Menyimpan...' : 'Simpan & Masuk sebagai Admin'}
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4" />
                {loading ? 'Memeriksa...' : 'Masuk dengan Username & Password'}
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
