import { useEffect, useState } from 'react';
import { Check, Copy, Download, Eye, EyeOff, KeyRound, Save, Wand2 } from 'lucide-react';
import { ProvisionedCredential, Student, Subject } from '../types/sas';

interface TeacherAccountsViewProps {
  subjects: Subject[];
  students: Student[];
  isCloudMode?: boolean;
  onSaveSubjectAccount: (
    subjectId: string,
    payload: {
      teacherUsername: string;
      teacherEmail?: string;
      teacherName: string;
      teacherNip: string;
      newPassword?: string;
    }
  ) => Promise<void>;
  onBulkProvision: (payload: {
    mode: 'random' | 'uniform';
    password?: string;
    overwriteExisting: boolean;
  }) => Promise<ProvisionedCredential[]>;
}

interface DraftAccount {
  teacherName: string;
  teacherUsername: string;
  teacherEmail: string;
  teacherNip: string;
  newPassword: string;
}

export function TeacherAccountsView({
  subjects,
  students,
  isCloudMode = false,
  onSaveSubjectAccount,
  onBulkProvision,
}: TeacherAccountsViewProps) {
  const [drafts, setDrafts] = useState<Record<string, DraftAccount>>({});
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  // Bulk provision state
  const [bulkMode, setBulkMode] = useState<'random' | 'uniform'>('random');
  const [uniformPassword, setUniformPassword] = useState('');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [generatedList, setGeneratedList] = useState<ProvisionedCredential[]>([]);
  const [copiedCreds, setCopiedCreds] = useState(false);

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

  async function handleSaveRow(subject: Subject) {
    const d = drafts[subject.id];
    if (!d) return;
    setSavingId(subject.id);
    setRowError(null);
    try {
      await onSaveSubjectAccount(subject.id, {
        teacherUsername: d.teacherUsername.trim().toLowerCase(),
        teacherEmail: d.teacherEmail.trim().toLowerCase(),
        teacherName: d.teacherName.trim(),
        teacherNip: d.teacherNip.trim(),
        newPassword: d.newPassword || undefined,
      });
      updateDraft(subject.id, 'newPassword', '');
      setSavedId(subject.id);
      setTimeout(() => {
        setSavedId((curr) => (curr === subject.id ? null : curr));
      }, 2500);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Gagal menyimpan akun guru.');
    } finally {
      setSavingId(null);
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
    const header = 'Mata Pelajaran,Nama Guru,Username,Password';
    const rows = generatedList.map(
      (c) =>
        `"${c.subjectName.replace(/"/g, '""')}","${c.teacherName.replace(/"/g, '""')}","${c.username}","${c.password}"`
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Daftar_Akun_Guru_Mapel.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeCount = subjects.filter((s) =>
    isCloudMode ? Boolean(s.teacherEmail) : Boolean(s.hasPassword)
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
              Akun Guru Mata Pelajaran ({activeCount}/{subjects.length} Aktif)
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              {isCloudMode
                ? 'Isikan Email Google masing-masing guru mapel agar guru dapat masuk langsung dari perangkat lain melalui Google ke database Cloud Firestore.'
                : 'Setiap mata pelajaran memiliki username dan password login tersendiri. Buat password otomatis untuk semua mapel sekaligus atau atur satu per satu pada tabel di bawah.'}
            </p>
          </div>
          {!isCloudMode && (
          <button
            type="submit"
            disabled={bulkLoading || (bulkMode === 'uniform' && uniformPassword.length < 6)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Wand2 className="w-3.5 h-3.5" />
            {bulkLoading ? 'Memproses...' : 'Buat Password Semua Mapel'}
          </button>
          )}
        </div>

        {!isCloudMode && (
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
                <th className="py-3 px-4 min-w-[210px]">Email Google (Cloud)</th>
                {!isCloudMode && <th className="py-3 px-4 min-w-[150px]">Username Login *</th>}
                {!isCloudMode && <th className="py-3 px-4 min-w-[170px]">Atur / Reset Password</th>}
                <th className="py-3 px-4 min-w-[140px]">NIP</th>
                <th className="py-3 px-4 w-32 text-right">Simpan</th>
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

                const isDirty =
                  draft.teacherName !== subj.teacherName ||
                  draft.teacherUsername.trim().toLowerCase() !==
                    subj.teacherUsername.trim().toLowerCase() ||
                  draft.teacherEmail.trim().toLowerCase() !==
                    (subj.teacherEmail ?? '').trim().toLowerCase() ||
                  draft.teacherNip !== subj.teacherNip ||
                  draft.newPassword.length > 0;

                const reveal = Boolean(showPasswords[subj.id]);

                return (
                  <tr key={subj.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-center font-mono-num text-xs text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{subj.name}</p>
                      <p className="text-[11px]">
                        {subj.teacherEmail ? (
                          <span className="text-emerald-700">Cloud: {subj.teacherEmail}</span>
                        ) : subj.hasPassword ? (
                          <span className="text-emerald-700">Password aktif</span>
                        ) : (
                          <span className="text-amber-700">Belum ada email / password</span>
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
                    {!isCloudMode && (
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={draft.teacherUsername}
                          onChange={(e) => updateDraft(subj.id, 'teacherUsername', e.target.value)}
                          placeholder="guru_mapel"
                          className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                    )}
                    {!isCloudMode && (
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
                            {reveal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>
                    )}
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
                      <button
                        type="button"
                        onClick={() => handleSaveRow(subj)}
                        disabled={savingId === subj.id}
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
