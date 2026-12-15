import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Save,
  Wand2,
} from 'lucide-react';
import { ProvisionedCredential, Student, Subject } from '../types/sas';
import { isValidCredentialUsername } from '../utils/passwordHash';

export interface SaveSubjectAccountInput {
  teacherUsername: string;
  teacherEmail?: string;
  teacherName: string;
  teacherNip: string;
  newPassword?: string;
}

interface TeacherAccountsViewProps {
  appName?: string;
  subjects: Subject[];
  students: Student[];
  isCloudMode?: boolean;
  onSaveSubjectAccount: (subjectId: string, payload: SaveSubjectAccountInput) => Promise<void>;
  onSaveAllSubjectAccounts?: (
    items: Array<SaveSubjectAccountInput & { subjectId: string }>
  ) => Promise<void>;
  onBulkProvision: (payload: {
    mode: 'random' | 'uniform';
    password?: string;
    overwriteExisting: boolean;
  }) => Promise<ProvisionedCredential[]>;
  onOpenTeacherPortal?: (subjectId: string) => void;
}

interface DraftAccount {
  teacherName: string;
  teacherUsername: string;
  teacherEmail: string;
  teacherNip: string;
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

export function TeacherAccountsView({
  appName = 'RaporSAS',
  subjects,
  students,
  isCloudMode = false,
  onSaveSubjectAccount,
  onSaveAllSubjectAccounts,
  onBulkProvision,
  onOpenTeacherPortal,
}: TeacherAccountsViewProps) {
  const [drafts, setDrafts] = useState<Record<string, DraftAccount>>({});
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [copiedLoginLink, setCopiedLoginLink] = useState(false);

  // Quick email fill helper (Cloud mode)
  const [quickEmail, setQuickEmail] = useState('');

  // Bulk provision state
  const [bulkMode, setBulkMode] = useState<'random' | 'uniform'>('random');
  const [uniformPassword, setUniformPassword] = useState('');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [generatedList, setGeneratedList] = useState<ProvisionedCredential[]>([]);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const portalUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, DraftAccount> = {};
      for (const s of subjects) {
        next[s.id] = {
          teacherName: prev[s.id]?.teacherName ?? s.teacherName,
          teacherUsername: prev[s.id]?.teacherUsername ?? s.teacherUsername,
          teacherEmail: prev[s.id]?.teacherEmail ?? (s.teacherEmail ?? ''),
          teacherNip: prev[s.id]?.teacherNip ?? s.teacherNip,
          newPassword: prev[s.id]?.newPassword ?? '',
        };
      }
      return next;
    });
  }, [subjects]);

  function updateDraft(subjectId: string, field: keyof DraftAccount, value: string) {
    setDrafts((prev) => ({
      ...prev,
      [subjectId]: {
        ...(prev[subjectId] ?? {
          teacherName: '',
          teacherUsername: '',
          teacherEmail: '',
          teacherNip: '',
          newPassword: '',
        }),
        [field]: value,
      },
    }));
  }

  function isRowDirty(subj: Subject, draft: DraftAccount): boolean {
    return (
      draft.teacherName.trim() !== subj.teacherName.trim() ||
      draft.teacherUsername.trim().toLowerCase() !== subj.teacherUsername.trim().toLowerCase() ||
      draft.teacherEmail.trim().toLowerCase() !== (subj.teacherEmail ?? '').trim().toLowerCase() ||
      draft.teacherNip.trim() !== subj.teacherNip.trim() ||
      draft.newPassword.length > 0
    );
  }

  const pendingSubjects = useMemo(() => {
    return subjects.filter((subj) => {
      const d = drafts[subj.id];
      if (!d) return false;
      return isRowDirty(subj, d);
    });
  }, [subjects, drafts]);

  async function handleSaveRow(subject: Subject) {
    const d = drafts[subject.id];
    if (!d) return;
    const cleanUsername = (d.teacherUsername.trim().toLowerCase() || subject.teacherUsername).trim();
    if (!isValidCredentialUsername(cleanUsername)) {
      setRowError(
        `Username untuk ${subject.name} minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).`
      );
      return;
    }
    if (d.newPassword && d.newPassword.length < 6) {
      setRowError(`Password baru untuk ${subject.name} minimal 6 karakter.`);
      return;
    }

    const cleanPayload: SaveSubjectAccountInput = {
      teacherUsername: cleanUsername,
      teacherEmail: d.teacherEmail.trim().toLowerCase(),
      teacherName: d.teacherName.trim(),
      teacherNip: d.teacherNip.trim(),
      newPassword: d.newPassword || undefined,
    };

    setSavingId(subject.id);
    setRowError(null);
    setSavedNotice(null);
    try {
      await onSaveSubjectAccount(subject.id, cleanPayload);
      setDrafts((prev) => ({
        ...prev,
        [subject.id]: {
          teacherName: cleanPayload.teacherName,
          teacherUsername: cleanPayload.teacherUsername,
          teacherEmail: cleanPayload.teacherEmail ?? '',
          teacherNip: cleanPayload.teacherNip,
          newPassword: '',
        },
      }));
      setSavedId(subject.id);
      setSavedNotice(
        isCloudMode
          ? `Akun Guru Mapel ${subject.name} (@${cleanPayload.teacherUsername}) tersimpan permanen di database Cloud.`
          : `Akun Guru Mapel ${subject.name} (@${cleanPayload.teacherUsername}) tersimpan.`
      );
      setTimeout(() => {
        setSavedId((curr) => (curr === subject.id ? null : curr));
      }, 2500);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal menyimpan akun guru.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleSaveAll() {
    const targets = pendingSubjects.length > 0 ? pendingSubjects : subjects;
    if (targets.length === 0) return;

    const prepared: Array<SaveSubjectAccountInput & { subjectId: string }> = [];
    for (const subj of targets) {
      const d = drafts[subj.id] ?? {
        teacherName: subj.teacherName,
        teacherUsername: subj.teacherUsername,
        teacherEmail: subj.teacherEmail ?? '',
        teacherNip: subj.teacherNip,
        newPassword: '',
      };
      const cleanUsername = (
        d.teacherUsername.trim().toLowerCase() || subj.teacherUsername
      ).trim();
      if (!isValidCredentialUsername(cleanUsername)) {
        setRowError(
          `Username untuk ${subj.name} minimal 3 karakter (huruf kecil, angka, titik, garis bawah, atau strip).`
        );
        return;
      }
      if (d.newPassword && d.newPassword.length < 6) {
        setRowError(`Password baru untuk ${subj.name} minimal 6 karakter.`);
        return;
      }
      prepared.push({
        subjectId: subj.id,
        teacherUsername: cleanUsername,
        teacherEmail: d.teacherEmail.trim().toLowerCase(),
        teacherName: d.teacherName.trim(),
        teacherNip: d.teacherNip.trim(),
        newPassword: d.newPassword || undefined,
      });
    }

    setSavingAll(true);
    setRowError(null);
    setSavedNotice(null);
    try {
      if (onSaveAllSubjectAccounts) {
        await onSaveAllSubjectAccounts(prepared);
      } else {
        for (const item of prepared) {
          await onSaveSubjectAccount(item.subjectId, item);
        }
      }
      setDrafts((prev) => {
        const next = { ...prev };
        for (const item of prepared) {
          next[item.subjectId] = {
            teacherName: item.teacherName,
            teacherUsername: item.teacherUsername,
            teacherEmail: item.teacherEmail ?? '',
            teacherNip: item.teacherNip,
            newPassword: '',
          };
        }
        return next;
      });
      setSavedNotice(
        isCloudMode
          ? `${prepared.length} akun Guru Mapel tersimpan permanen di database Cloud dan siap digunakan login.`
          : `${prepared.length} akun Guru Mapel berhasil disimpan.`
      );
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal menyimpan akun guru secara massal.');
    } finally {
      setSavingAll(false);
    }
  }

  function handleFillEmptyEmails() {
    const cleaned = quickEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setRowError('Masukkan alamat Email Google yang valid terlebih dahulu.');
      return;
    }
    setRowError(null);
    let updatedCount = 0;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const subj of subjects) {
        const curr = next[subj.id] ?? {
          teacherName: subj.teacherName,
          teacherUsername: subj.teacherUsername,
          teacherEmail: subj.teacherEmail ?? '',
          teacherNip: subj.teacherNip,
          newPassword: '',
        };
        if (!curr.teacherEmail.trim()) {
          next[subj.id] = { ...curr, teacherEmail: cleaned };
          updatedCount += 1;
        }
      }
      return next;
    });
    if (updatedCount > 0) {
      setSavedNotice(
        `Email ${cleaned} diisikan ke ${updatedCount} mapel yang masih kosong. Klik "Simpan Permanen" untuk mengaktifkan akses.`
      );
      setQuickEmail('');
    } else {
      setSavedNotice('Semua mata pelajaran sudah terisi Email Google.');
    }
  }

  function handleCopyLoginLink() {
    if (!portalUrl) return;
    const msg = `Portal Input Nilai Guru Mapel ${appName}:\n${portalUrl}\n\nCara masuk:\n1. Buka tautan di atas.\n2. Masukkan Username & Password Guru Mapel yang diberikan Admin, atau pilih "Masuk via Google" jika email Google Anda telah didaftarkan.`;
    navigator.clipboard?.writeText(msg);
    setCopiedLoginLink(true);
    setTimeout(() => setCopiedLoginLink(false), 2500);
  }

  async function handleBulkProvision(e: React.FormEvent) {
    e.preventDefault();
    setBulkLoading(true);
    setRowError(null);
    setSavedNotice(null);
    try {
      const creds = await onBulkProvision({
        mode: bulkMode,
        password: bulkMode === 'uniform' ? uniformPassword : undefined,
        overwriteExisting,
      });
      setGeneratedList(creds);
      if (bulkMode === 'uniform') setUniformPassword('');
      setSavedNotice(
        isCloudMode
          ? 'Username & password Guru Mapel telah dibuat dan disimpan permanen di database Cloud.'
          : 'Username & password Guru Mapel telah dibuat dan siap dibagikan.'
      );
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal membuat akun massal.');
    } finally {
      setBulkLoading(false);
    }
  }

  function handleCopyCredentials() {
    const text = generatedList
      .map(
        (c) =>
          `${c.subjectName} | Nama: ${c.teacherName || '-'} | Username: ${c.username} | Password: ${c.password}`
      )
      .join('\n');
    navigator.clipboard?.writeText(text);
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2000);
  }

  function handleDownloadCredentialsCsv() {
    const header = ['Mata Pelajaran', 'Nama Guru', 'Username', 'Password']
      .map(sanitizeCsvCell)
      .join(',');
    const rows = generatedList.map((c) =>
      [c.subjectName, c.teacherName, c.username, c.password].map(sanitizeCsvCell).join(',')
    );
    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Daftar_Akun_Guru_Mapel.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeCount = subjects.filter(
    (s) => Boolean(s.hasPassword) || Boolean(s.teacherEmail)
  ).length;

  return (
    <div className="space-y-6">
      {/* Header & Bulk Actions Card */}
      <form
        onSubmit={handleBulkProvision}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900">
              Akun Guru Mata Pelajaran ({activeCount}/{subjects.length} Aktif)
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              {isCloudMode
                ? 'Atur Username & Password (dan/atau Email Google) untuk masing-masing Guru Mapel, lalu klik Simpan Permanen atau Buat Password Semua Mapel agar setiap guru dapat login mandiri untuk menginput nilai.'
                : 'Setiap mata pelajaran memiliki username dan password login tersendiri. Buat password otomatis untuk semua mapel sekaligus atau atur satu per satu pada tabel di bawah.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={savingAll || bulkLoading || subjects.length === 0}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                pendingSubjects.length > 0
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              {savingAll
                ? 'Menyimpan...'
                : pendingSubjects.length > 0
                  ? `Simpan Permanen (${pendingSubjects.length})`
                  : 'Simpan Permanen Semua'}
            </button>

            {onOpenTeacherPortal && subjects.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenTeacherPortal(subjects[0].id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka Portal Guru Mapel
              </button>
            )}

            <button
              type="submit"
              disabled={
                bulkLoading || savingAll || (bulkMode === 'uniform' && uniformPassword.length < 6)
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {bulkLoading ? 'Memproses...' : 'Buat Password Semua Mapel'}
            </button>
          </div>
        </div>

        {/* Bulk Password Controls */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="bulkMode"
              checked={bulkMode === 'random'}
              onChange={() => setBulkMode('random')}
              className="accent-blue-800"
            />
            Password Acak Aman (Otomatis per mapel)
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="bulkMode"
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

        {/* Cloud Access Link & Quick Email Helper */}
        {isCloudMode && (
          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <Link2 className="w-3.5 h-3.5 text-blue-800" />
                Link Login Guru Mapel:
              </span>
              {portalUrl && (
                <code className="px-2 py-1 bg-slate-100 border border-slate-200 rounded font-mono-num text-[11px] text-slate-800">
                  {portalUrl}
                </code>
              )}
              <button
                type="button"
                onClick={handleCopyLoginLink}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 whitespace-nowrap"
              >
                {copiedLoginLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    Link Disalin
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Salin Link &amp; Panduan Login
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="email"
                value={quickEmail}
                onChange={(e) => setQuickEmail(e.target.value)}
                placeholder="Isi email Google ke mapel kosong..."
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700 w-64"
              />
              <button
                type="button"
                onClick={handleFillEmptyEmails}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded hover:bg-slate-200 whitespace-nowrap"
              >
                Terapkan ke Mapel Kosong
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Newly Generated Credentials Drawer */}
      {generatedList.length > 0 && (
        <div className="bg-white border border-emerald-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 bg-emerald-50/70 border-b border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-emerald-950">
                Daftar Username &amp; Password Guru Baru ({generatedList.length} Mapel)
              </h3>
              <p className="text-xs text-emerald-800">
                Salin atau unduh daftar ini sekarang untuk dibagikan kepada masing-masing guru mapel.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-50"
              >
                {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCreds ? 'Disalin' : 'Salin Daftar'}
              </button>
              <button
                type="button"
                onClick={handleDownloadCredentialsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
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
                  <th className="py-2 px-4">Mata Pelajaran</th>
                  <th className="py-2 px-4">Nama Guru</th>
                  <th className="py-2 px-4">Username</th>
                  <th className="py-2 px-4">Password</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {generatedList.map((item) => (
                  <tr key={item.subjectId}>
                    <td className="py-2 px-4 font-medium text-slate-900">{item.subjectName}</td>
                    <td className="py-2 px-4 text-slate-600">{item.teacherName || '-'}</td>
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

      {savedNotice && (
        <div className="p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {rowError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
          {rowError}
        </div>
      )}

      {/* Per-Subject Account Editor Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-12 text-center">No</th>
                <th className="py-3 px-4 min-w-[200px]">Mata Pelajaran</th>
                <th className="py-3 px-4 w-20 text-right">Siswa</th>
                <th className="py-3 px-4 min-w-[180px]">Nama Guru</th>
                <th className="py-3 px-4 min-w-[200px]">Email Google (Opsional)</th>
                <th className="py-3 px-4 min-w-[150px]">Username Login *</th>
                <th className="py-3 px-4 min-w-[170px]">Atur / Reset Password</th>
                <th className="py-3 px-4 min-w-[140px]">NIP</th>
                <th className="py-3 px-4 w-52 text-right">Aksi &amp; Simpan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subjects.map((subj, idx) => {
                const draft = drafts[subj.id] ?? {
                  teacherName: subj.teacherName,
                  teacherUsername: subj.teacherUsername,
                  teacherEmail: subj.teacherEmail ?? '',
                  teacherNip: subj.teacherNip,
                  newPassword: '',
                };

                const enrolledCount = students.filter(
                  (st) => st.enrolledSubjectIds.length === 0 || st.enrolledSubjectIds.includes(subj.id)
                ).length;

                const isDirty = isRowDirty(subj, draft);
                const reveal = Boolean(showPasswords[subj.id]);

                return (
                  <tr key={subj.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-center font-mono-num text-xs text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{subj.name}</p>
                      <p className="text-[11px]">
                        {subj.teacherEmail && subj.hasPassword ? (
                          <span className="text-emerald-700">
                            Aktif · @{subj.teacherUsername} &amp; Google
                          </span>
                        ) : subj.hasPassword ? (
                          <span className="text-emerald-700">
                            Aktif · Password (@{subj.teacherUsername})
                          </span>
                        ) : subj.teacherEmail ? (
                          <span className="text-emerald-700">Aktif · Google: {subj.teacherEmail}</span>
                        ) : (
                          <span className="text-amber-700">Belum ada password / email</span>
                        )}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-xs text-slate-600">
                      {enrolledCount}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.teacherName}
                        onChange={(e) => updateDraft(subj.id, 'teacherName', e.target.value)}
                        placeholder="Nama & gelar guru"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="email"
                        value={draft.teacherEmail}
                        onChange={(e) => updateDraft(subj.id, 'teacherEmail', e.target.value)}
                        placeholder="guru@gmail.com"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.teacherUsername}
                        onChange={(e) => updateDraft(subj.id, 'teacherUsername', e.target.value)}
                        placeholder="guru_mapel"
                        className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <div className="relative">
                        <input
                          type={reveal ? 'text' : 'password'}
                          value={draft.newPassword}
                          onChange={(e) => updateDraft(subj.id, 'newPassword', e.target.value)}
                          placeholder={subj.hasPassword ? 'Isi untuk ubah' : 'Min. 6 karakter'}
                          className="w-full pl-2.5 pr-8 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowPasswords((prev) => ({ ...prev, [subj.id]: !prev[subj.id] }))
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          aria-label="Lihat password"
                        >
                          {reveal ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={draft.teacherNip}
                        onChange={(e) => updateDraft(subj.id, 'teacherNip', e.target.value)}
                        placeholder="NIP"
                        className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                      />
                    </td>
                    <td className="py-2 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {onOpenTeacherPortal && (
                          <button
                            type="button"
                            onClick={() => onOpenTeacherPortal(subj.id)}
                            title={`Buka Portal Input Nilai ${subj.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Input Nilai
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSaveRow(subj)}
                          disabled={savingId === subj.id || savingAll}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            savedId === subj.id
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : isDirty
                                ? 'bg-blue-800 text-white hover:bg-blue-900'
                                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {savedId === subj.id ? (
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
                              {savingId === subj.id ? 'Menyimpan...' : 'Simpan'}
                            </>
                          )}
                        </button>
                      </div>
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
