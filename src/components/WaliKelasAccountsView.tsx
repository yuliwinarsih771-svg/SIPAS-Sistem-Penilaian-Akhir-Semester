import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Eye, EyeOff, KeyRound, Save, Wand2 } from 'lucide-react';
import {
  ProvisionedWaliCredential,
  SchoolConfig,
  Student,
  WaliKelasAccount,
} from '../types/sas';

interface WaliKelasAccountsViewProps {
  accounts: WaliKelasAccount[];
  availableClasses: string[];
  students: Student[];
  school: SchoolConfig;
  isCloudMode?: boolean;
  onSaveWaliAccount: (
    className: string,
    payload: {
      username: string;
      waliEmail?: string;
      fullName: string;
      nip: string;
      newPassword?: string;
    }
  ) => Promise<void>;
  onBulkProvision: (payload: {
    mode: 'random' | 'uniform';
    password?: string;
    overwriteExisting: boolean;
  }) => Promise<ProvisionedWaliCredential[]>;
}

interface DraftWaliAccount {
  fullName: string;
  username: string;
  waliEmail: string;
  nip: string;
  newPassword: string;
}

function sanitizeCsvCell(value: string): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function defaultUsernameForClass(className: string): string {
  const slug = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `wali_${slug || 'kelas'}`;
}

export function WaliKelasAccountsView({
  accounts,
  availableClasses,
  students,
  school,
  isCloudMode = false,
  onSaveWaliAccount,
  onBulkProvision,
}: WaliKelasAccountsViewProps) {
  const normalizedRows = useMemo<WaliKelasAccount[]>(() => {
    const accountMap = new Map(
      accounts.map((acc) => [acc.className.trim().toLowerCase(), acc])
    );

    return availableClasses.map((cls) => {
      const existing = accountMap.get(cls.toLowerCase());
      if (existing) return existing;

      const isDefaultClass = cls.toLowerCase() === (school.kelas || '').trim().toLowerCase();
      return {
        id: `wali_${cls.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
        className: cls,
        username: defaultUsernameForClass(cls),
        waliEmail: '',
        fullName: isDefaultClass ? school.waliKelasNama : `Wali Kelas ${cls}`,
        nip: isDefaultClass ? school.waliKelasNip : '',
        hasPassword: false,
      };
    });
  }, [accounts, availableClasses, school.kelas, school.waliKelasNama, school.waliKelasNip]);

  const [drafts, setDrafts] = useState<Record<string, DraftWaliAccount>>({});
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});
  const [savingClass, setSavingClass] = useState<string | null>(null);
  const [savedClass, setSavedClass] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const [bulkMode, setBulkMode] = useState<'random' | 'uniform'>('random');
  const [uniformPassword, setUniformPassword] = useState('');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [generatedList, setGeneratedList] = useState<ProvisionedWaliCredential[]>([]);
  const [copiedCreds, setCopiedCreds] = useState(false);

  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, DraftWaliAccount> = {};
      for (const row of normalizedRows) {
        next[row.className] = {
          fullName: prev[row.className]?.fullName ?? row.fullName,
          username: prev[row.className]?.username ?? row.username,
          waliEmail: prev[row.className]?.waliEmail ?? (row.waliEmail ?? ''),
          nip: prev[row.className]?.nip ?? row.nip,
          newPassword: prev[row.className]?.newPassword ?? '',
        };
      }
      return next;
    });
  }, [normalizedRows]);

  function updateDraft(className: string, field: keyof DraftWaliAccount, value: string) {
    setDrafts((prev) => ({
      ...prev,
      [className]: {
        ...(prev[className] ?? {
          fullName: '',
          username: '',
          waliEmail: '',
          nip: '',
          newPassword: '',
        }),
        [field]: value,
      },
    }));
  }

  async function handleSaveRow(row: WaliKelasAccount) {
    const d = drafts[row.className];
    if (!d) return;
    if (d.newPassword && d.newPassword.length < 6) {
      setRowError('Password baru minimal 6 karakter.');
      return;
    }
    setSavingClass(row.className);
    setRowError(null);
    try {
      await onSaveWaliAccount(row.className, {
        username: d.username.trim().toLowerCase(),
        waliEmail: d.waliEmail.trim().toLowerCase(),
        fullName: d.fullName.trim(),
        nip: d.nip.trim(),
        newPassword: d.newPassword || undefined,
      });
      updateDraft(row.className, 'newPassword', '');
      setSavedClass(row.className);
      setTimeout(() => {
        setSavedClass((curr) => (curr === row.className ? null : curr));
      }, 2500);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal menyimpan akun wali kelas.');
    } finally {
      setSavingClass(null);
    }
  }

  async function handleBulkProvision(e: React.FormEvent) {
    e.preventDefault();
    setBulkLoading(true);
    setRowError(null);
    try {
      const creds = await onBulkProvision({
        mode: bulkMode,
        password: bulkMode === 'uniform' ? uniformPassword : undefined,
        overwriteExisting,
      });
      setGeneratedList(creds);
      if (bulkMode === 'uniform') setUniformPassword('');
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal membuat akun wali kelas massal.');
    } finally {
      setBulkLoading(false);
    }
  }

  function handleCopyCredentials() {
    const text = generatedList
      .map(
        (c) =>
          `Kelas ${c.className} | Nama: ${c.fullName || '-'} | Username: ${c.username} | Password: ${c.password}`
      )
      .join('\n');
    navigator.clipboard?.writeText(text);
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2000);
  }

  function handleDownloadCredentialsCsv() {
    const header = ['Kelas Asuhan', 'Nama Wali Kelas', 'Username', 'Password']
      .map(sanitizeCsvCell)
      .join(',');
    const rows = generatedList.map((c) =>
      [c.className, c.fullName, c.username, c.password].map(sanitizeCsvCell).join(',')
    );
    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Daftar_Akun_Wali_Kelas.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeCount = normalizedRows.filter(
    (r) => Boolean(r.waliEmail) || Boolean(r.hasPassword)
  ).length;

  return (
    <div className="space-y-6">
      {/* Bulk Provision Card */}
      <form
        onSubmit={handleBulkProvision}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900">
              Akun Wali Kelas ({activeCount}/{normalizedRows.length} Kelas Aktif)
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              {isCloudMode
                ? 'Isikan Email Google (untuk akses Cloud lintas perangkat) serta atur Username & Password untuk masing-masing Wali Kelas agar dapat mengecek kelas asuhannya.'
                : 'Buat username dan password khusus untuk setiap Wali Kelas agar saat login mereka otomatis mengetahui kelas asuhannya, memantau rekap nilai siswa, mengisi catatan wali kelas, dan mencetak rapor kelas tersebut.'}
            </p>
          </div>
          <button
            type="submit"
            disabled={bulkLoading || (bulkMode === 'uniform' && uniformPassword.length < 6)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Wand2 className="w-3.5 h-3.5" />
            {bulkLoading ? 'Memproses...' : 'Buat Password Semua Wali Kelas'}
          </button>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="waliBulkMode"
              checked={bulkMode === 'random'}
              onChange={() => setBulkMode('random')}
              className="accent-blue-800"
            />
            Password Acak Aman (Otomatis per kelas)
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="waliBulkMode"
              checked={bulkMode === 'uniform'}
              onChange={() => setBulkMode('uniform')}
              className="accent-blue-800"
            />
            Password Awal Seragam
          </label>

          {bulkMode === 'uniform' && (
            <input
              type="text"
              minLength={6}
              required
              value={uniformPassword}
              onChange={(e) => setUniformPassword(e.target.value)}
              placeholder="Password awal (min. 6 karakter)"
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700 w-56"
            />
          )}

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={overwriteExisting}
              onChange={(e) => setOverwriteExisting(e.target.checked)}
              className="accent-blue-800"
            />
            Timpa akun yang sudah memiliki password
          </label>
        </div>
      </form>

      {/* Newly Generated Credentials */}
      {generatedList.length > 0 && (
        <div className="bg-white border border-emerald-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 bg-emerald-50/70 border-b border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-emerald-950">
                Daftar Username &amp; Password Wali Kelas Baru ({generatedList.length} Kelas)
              </h3>
              <p className="text-xs text-emerald-800">
                Salin atau unduh daftar ini sekarang untuk dibagikan kepada masing-masing Wali
                Kelas.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-50 whitespace-nowrap shrink-0"
              >
                {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCreds ? 'Disalin' : 'Salin Daftar'}
              </button>
              <button
                type="button"
                onClick={handleDownloadCredentialsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh CSV Akun
              </button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="py-2 px-4">Kelas Asuhan</th>
                  <th className="py-2 px-4">Nama Wali Kelas</th>
                  <th className="py-2 px-4">Username</th>
                  <th className="py-2 px-4">Password</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {generatedList.map((item) => (
                  <tr key={item.className}>
                    <td className="py-2 px-4 font-semibold text-slate-900">
                      Kelas {item.className}
                    </td>
                    <td className="py-2 px-4 text-slate-600">{item.fullName || '-'}</td>
                    <td className="py-2 px-4 font-mono-num text-blue-900 font-semibold">
                      {item.username}
                    </td>
                    <td className="py-2 px-4 font-mono-num text-slate-900 font-semibold">
                      {item.password}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {rowError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
          {rowError}
        </div>
      )}

      {/* Per-Class Account Editor Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-12 text-center">No</th>
                <th className="py-3 px-4 min-w-[140px]">Kelas Asuhan</th>
                <th className="py-3 px-4 w-20 text-right">Siswa</th>
                <th className="py-3 px-4 min-w-[180px]">Nama Wali Kelas</th>
                <th className="py-3 px-4 min-w-[210px]">Email Google (Cloud)</th>
                <th className="py-3 px-4 min-w-[150px]">Username Login *</th>
                <th className="py-3 px-4 min-w-[175px]">Password</th>
                <th className="py-3 px-4 min-w-[140px]">NIP</th>
                <th className="py-3 px-4 w-32 text-right">Simpan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {normalizedRows.map((row, idx) => {
                const draft = drafts[row.className] ?? {
                  fullName: row.fullName,
                  username: row.username,
                  waliEmail: row.waliEmail ?? '',
                  nip: row.nip,
                  newPassword: '',
                };

                const studentCount = students.filter(
                  (st) => (st.kelas || school.kelas || '').trim() === row.className
                ).length;

                const isDirty =
                  draft.fullName !== row.fullName ||
                  draft.username.trim().toLowerCase() !== row.username.trim().toLowerCase() ||
                  draft.waliEmail.trim().toLowerCase() !==
                    (row.waliEmail ?? '').trim().toLowerCase() ||
                  draft.nip !== row.nip ||
                  draft.newPassword.length > 0;

                const reveal = Boolean(showPasswords[row.className]);

                return (
                  <tr key={row.className} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-center font-mono-num text-xs text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-slate-900">Kelas {row.className}</p>
                      <p className="text-[11px]">
                        {row.waliEmail && row.hasPassword ? (
                          <span className="text-emerald-700">Cloud &amp; Password aktif</span>
                        ) : row.waliEmail ? (
                          <span className="text-emerald-700">Cloud: {row.waliEmail}</span>
                        ) : row.hasPassword ? (
                          <span className="text-emerald-700">Password aktif</span>
                        ) : (
                          <span className="text-amber-700">Belum ada email / password</span>
                        )}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-xs text-slate-600">
                      {studentCount}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.fullName}
                        onChange={(e) => updateDraft(row.className, 'fullName', e.target.value)}
                        placeholder="Nama & gelar wali kelas"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="email"
                        value={draft.waliEmail}
                        onChange={(e) => updateDraft(row.className, 'waliEmail', e.target.value)}
                        placeholder="walikelas@gmail.com"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.username}
                        onChange={(e) => updateDraft(row.className, 'username', e.target.value)}
                        placeholder={defaultUsernameForClass(row.className)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <div className="relative">
                        <input
                          type={reveal ? 'text' : 'password'}
                          value={draft.newPassword}
                          onChange={(e) => updateDraft(row.className, 'newPassword', e.target.value)}
                          placeholder={row.hasPassword ? 'Isi untuk ubah' : 'Min. 6 karakter'}
                          className="w-full pl-2.5 pr-8 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowPasswords((prev) => ({
                              ...prev,
                              [row.className]: !prev[row.className],
                            }))
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          aria-label="Lihat password"
                        >
                          {reveal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.nip}
                        onChange={(e) => updateDraft(row.className, 'nip', e.target.value)}
                        placeholder="NIP"
                        className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleSaveRow(row)}
                        disabled={savingClass === row.className}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          savedClass === row.className
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : isDirty
                              ? 'bg-blue-800 text-white hover:bg-blue-900'
                              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {savedClass === row.className ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Tersimpan
                          </>
                        ) : (
                          <>
                            {draft.newPassword ? (
                              <KeyRound className="w-3.5 h-3.5" />
                            ) : (
                              <Save className="w-3.5 h-3.5" />
                            )}
                            {savingClass === row.className ? 'Menyimpan...' : 'Simpan'}
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
