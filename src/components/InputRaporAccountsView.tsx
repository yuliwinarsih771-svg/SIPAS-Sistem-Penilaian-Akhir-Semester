import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Edit3,
  Eye,
  EyeOff,
  FilePlus2,
  KeyRound,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  PersonalSyncPacket,
  parsePersonalSyncInput,
} from '../utils/personalSyncPacket';
import {
  InputRaporAccount,
  InputRaporEntry,
  PERSONAL_ACCOUNT_STATUS_OPTIONS,
  PersonalAccountStatus,
  Subject,
  WaliKelasAccount,
  getPersonalAccountStatusLabel,
  normalizePersonalAccountStatus,
} from '../types/sas';
import {
  generateReadablePasswordClient,
  isValidCredentialUsername,
} from '../utils/passwordHash';
import { resolveWaliAccountForClass } from '../utils/semesterFilter';

export interface SaveInputRaporAccountInput {
  id?: string;
  username: string;
  email?: string;
  fullName: string;
  note?: string;
  accountStatus?: PersonalAccountStatus;
  waliClassName?: string;
  active: boolean;
  newPassword?: string;
}

interface InputRaporAccountsViewProps {
  appName: string;
  accounts: InputRaporAccount[];
  entries?: InputRaporEntry[];
  subjects: Subject[];
  waliAccounts: WaliKelasAccount[];
  availableClasses?: string[];
  activeTahunPelajaran?: string;
  isCloudMode?: boolean;
  onSaveAccount: (payload: SaveInputRaporAccountInput) => Promise<InputRaporAccount>;
  onDeleteAccount: (account: InputRaporAccount) => Promise<void>;
  onSyncAllDatabases?: () => Promise<string>;
  onImportPersonalSyncPacket?: (packet: PersonalSyncPacket) => Promise<string>;
  onOpenPrintPreview?: (studentId: string, entryKelas?: string) => void;
  onOpenFinalReport?: (studentId: string, entryKelas?: string) => void;
}

interface LastIssuedCredential {
  fullName: string;
  username: string;
  email?: string;
  accountStatus?: PersonalAccountStatus;
  waliClassName?: string;
  password?: string;
}

function getStatusBadgeClasses(status?: PersonalAccountStatus): string {
  if (status === 'admin') {
    return 'bg-indigo-50 text-indigo-800 border-indigo-200';
  }
  if (status === 'walikelas') {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  if (status === 'guru_mapel') {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  if (status === 'siswa') {
    return 'bg-sky-50 text-sky-800 border-sky-200';
  }
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

function suggestUsernameFromName(fullName: string, existingSet: Set<string>): string {
  const baseSlug = fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20);
  const rawBase = baseSlug ? `rapor_${baseSlug}` : 'operator_rapor';
  if (!existingSet.has(rawBase)) return rawBase;
  let counter = 2;
  while (existingSet.has(`${rawBase}_${counter}`)) {
    counter += 1;
  }
  return `${rawBase}_${counter}`;
}

export function InputRaporAccountsView({
  appName,
  accounts,
  entries = [],
  subjects,
  waliAccounts,
  availableClasses = [],
  activeTahunPelajaran,
  isCloudMode = false,
  onSaveAccount,
  onDeleteAccount,
  onSyncAllDatabases,
  onImportPersonalSyncPacket,
  onOpenPrintPreview,
  onOpenFinalReport,
}: InputRaporAccountsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [accountStatus, setAccountStatus] = useState<PersonalAccountStatus>('siswa');
  const [waliClassName, setWaliClassName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [active, setActive] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const allWaliClassOptions = useMemo(() => {
    const classNames = new Set<string>();
    for (const c of availableClasses) {
      const cls = (c ?? '').trim();
      if (cls) classNames.add(cls);
    }
    for (const w of waliAccounts) {
      const cls = (w.className ?? '').trim();
      if (cls) classNames.add(cls);
    }
    return Array.from(classNames)
      .sort((a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }))
      .map((cls) => {
        const matched = resolveWaliAccountForClass(waliAccounts, cls, activeTahunPelajaran);
        return { className: cls, waliName: (matched?.fullName ?? '').trim() };
      });
  }, [availableClasses, waliAccounts, activeTahunPelajaran]);

  const [saving, setSaving] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importCodeText, setImportCodeText] = useState('');
  const [importingPacket, setImportingPacket] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [issuedCred, setIssuedCred] = useState<LastIssuedCredential | null>(null);
  const [copiedCred, setCopiedCred] = useState(false);
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
  const [filterAccountId, setFilterAccountId] = useState<string>('ALL');

  const effectiveFilterAccountId =
    filterAccountId === 'ALL' || accounts.some((a) => a.id === filterAccountId)
      ? filterAccountId
      : 'ALL';

  const selectedFilterAccount =
    effectiveFilterAccountId === 'ALL'
      ? undefined
      : accounts.find((a) => a.id === effectiveFilterAccountId);

  const countEntriesForAccount = (acc: InputRaporAccount) => {
    const uname = acc.username.trim().toLowerCase();
    return entries.filter(
      (e) =>
        e.accountId === acc.id ||
        (Boolean(uname) && (e.accountUsername || '').trim().toLowerCase() === uname)
    ).length;
  };

  const filteredEntries = useMemo(() => {
    if (effectiveFilterAccountId === 'ALL' || !selectedFilterAccount) return entries;
    const uname = selectedFilterAccount.username.trim().toLowerCase();
    return entries.filter(
      (e) =>
        e.accountId === selectedFilterAccount.id ||
        (Boolean(uname) && (e.accountUsername || '').trim().toLowerCase() === uname)
    );
  }, [entries, effectiveFilterAccountId, selectedFilterAccount]);

  const usedUsernames = useMemo(() => {
    const set = new Set<string>(['admin']);
    for (const s of subjects) {
      if (s.teacherUsername?.trim()) set.add(s.teacherUsername.trim().toLowerCase());
    }
    for (const w of waliAccounts) {
      if (w.username?.trim()) set.add(w.username.trim().toLowerCase());
    }
    for (const a of accounts) {
      if (a.id !== editingId && a.username?.trim()) {
        set.add(a.username.trim().toLowerCase());
      }
    }
    return set;
  }, [subjects, waliAccounts, accounts, editingId]);

  const activeCount = useMemo(
    () => accounts.filter((a) => a.active !== false).length,
    [accounts]
  );

  function resetForm() {
    setEditingId(null);
    setFullName('');
    setUsername('');
    setEmail('');
    setNote('');
    setAccountStatus('siswa');
    setWaliClassName('');
    setNewPassword('');
    setActive(true);
    setShowPassword(false);
  }

  function startEdit(acc: InputRaporAccount) {
    setEditingId(acc.id);
    setFullName(acc.fullName);
    setUsername(acc.username);
    setEmail(acc.email ?? '');
    setNote(acc.note ?? '');
    const normalizedStatus = normalizePersonalAccountStatus(acc.accountStatus) ?? 'siswa';
    setAccountStatus(normalizedStatus);
    setWaliClassName(normalizedStatus === 'walikelas' ? (acc.waliClassName ?? '') : '');
    setNewPassword('');
    setActive(acc.active !== false);
    setShowPassword(false);
    setErrorMsg(null);
    setNoticeMsg(null);
  }

  function handleGeneratePassword() {
    setNewPassword(generateReadablePasswordClient(8));
    setShowPassword(true);
  }

  function handleAutoUsername() {
    const suggestion = suggestUsernameFromName(fullName, usedUsernames);
    setUsername(suggestion);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);

    const cleanName = fullName.trim();
    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName) {
      setErrorMsg('Nama lengkap pemegang akun wajib diisi.');
      return;
    }
    if (!isValidCredentialUsername(cleanUsername)) {
      setErrorMsg(
        'Username minimal 3 karakter dan hanya boleh huruf kecil, angka, titik (.), garis bawah (_), atau strip (-).'
      );
      return;
    }
    if (usedUsernames.has(cleanUsername)) {
      setErrorMsg('Username sudah dipakai oleh akun lain. Gunakan username berbeda.');
      return;
    }
    if (!editingId && newPassword.length < 6) {
      setErrorMsg('Password wajib diisi minimal 6 karakter saat membuat akun baru.');
      return;
    }
    if (editingId && newPassword && newPassword.length < 6) {
      setErrorMsg('Password baru minimal 6 karakter.');
      return;
    }
    const cleanWaliClass = accountStatus === 'walikelas' ? waliClassName.trim() : '';
    if (accountStatus === 'walikelas' && allWaliClassOptions.length > 0 && !cleanWaliClass) {
      setErrorMsg('Pilih kelas wali kelas terlebih dahulu.');
      return;
    }

    setSaving(true);
    try {
      const saved = await onSaveAccount({
        ...(editingId ? { id: editingId } : {}),
        username: cleanUsername,
        email: cleanEmail,
        fullName: cleanName,
        note: note.trim(),
        accountStatus,
        waliClassName: cleanWaliClass,
        active,
        ...(newPassword ? { newPassword } : {}),
      });

      if (!editingId || newPassword) {
        setIssuedCred({
          fullName: saved.fullName,
          username: saved.username,
          email: saved.email || undefined,
          accountStatus: saved.accountStatus ?? accountStatus,
          waliClassName:
            (saved.accountStatus ?? accountStatus) === 'walikelas'
              ? saved.waliClassName || cleanWaliClass || undefined
              : undefined,
          password: newPassword || undefined,
        });
      }

      setNoticeMsg(
        editingId
          ? `Akun personal ${saved.fullName} (@${saved.username}) berhasil diperbarui.`
          : `Akun personal ${saved.fullName} (@${saved.username}) berhasil dibuat.`
      );
      resetForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan akun personal.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(acc: InputRaporAccount) {
    setBusyId(acc.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const nextActive = acc.active === false;
      await onSaveAccount({
        id: acc.id,
        username: acc.username,
        email: acc.email ?? '',
        fullName: acc.fullName,
        note: acc.note ?? '',
        ...(acc.accountStatus ? { accountStatus: acc.accountStatus } : {}),
        ...(acc.accountStatus === 'walikelas' && acc.waliClassName
          ? { waliClassName: acc.waliClassName }
          : {}),
        active: nextActive,
      });
      setNoticeMsg(
        nextActive
          ? `Akun ${acc.fullName} (@${acc.username}) diaktifkan kembali.`
          : `Akun ${acc.fullName} (@${acc.username}) dinonaktifkan.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status akun.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete(acc: InputRaporAccount) {
    setBusyId(acc.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await onDeleteAccount(acc);
      if (editingId === acc.id) resetForm();
      setConfirmDeleteId(null);
      setNoticeMsg(`Akun ${acc.fullName} (@${acc.username}) telah dihapus.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus akun.');
    } finally {
      setBusyId(null);
    }
  }

  function handleCopyIssuedCredential() {
    if (!issuedCred) return;
    const lines = [
      `Akses ${appName} — Khusus Input Data Rapor Jadi`,
      `Nama: ${issuedCred.fullName}`,
      ...(issuedCred.accountStatus
        ? [
            `Status Akun: ${getPersonalAccountStatusLabel(issuedCred.accountStatus)}${
              issuedCred.accountStatus === 'walikelas' && issuedCred.waliClassName
                ? ` (${issuedCred.waliClassName})`
                : ''
            }`,
          ]
        : []),
      `Alamat Aplikasi: ${window.location.origin}`,
      `Username: ${issuedCred.username}`,
      ...(issuedCred.password ? [`Password: ${issuedCred.password}`] : []),
      ...(issuedCred.email ? [`Email Google (Cloud): ${issuedCred.email}`] : []),
    ];
    navigator.clipboard?.writeText(lines.join('\n'));
    setCopiedCred(true);
    window.setTimeout(() => setCopiedCred(false), 2000);
  }

  return (
    <div className="space-y-6">
      {/* Explanation Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Akun Personal Khusus Input Data Rapor Jadi ({activeCount}/{accounts.length} Aktif)
            </h2>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded">
              <FilePlus2 className="w-3 h-3" />
              Hanya Menu Input Data Rapor Jadi
            </span>
          </div>
          <p className="text-xs text-slate-600 max-w-3xl">
            {isCloudMode
              ? 'Buat akun personal untuk operator/staf atau guru tertentu. Saat login (via Username & Password maupun Email Google Cloud), mereka langsung masuk ke halaman Input Data Rapor Jadi saja dan tidak dapat membuka pengaturan sekolah, manajemen akun, cetak laporan, atau menghapus data siswa.'
              : 'Buat akun personal untuk operator/staf yang bertugas menginput data rapor jadi. Saat login dengan Username & Password di bawah, mereka hanya dapat mengakses form Input Data Rapor Jadi dan Impor Massal Excel.'}
          </p>
        </div>
      </div>

      {noticeMsg && (
        <div className="p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
          {errorMsg}
        </div>
      )}

      {/* Copyable Issued Credential Box */}
      {issuedCred && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-emerald-950">
                Kredensial Login Akun Personal Siap Dibagikan
              </h3>
              <p className="text-[11px] text-emerald-800">
                Simpan atau salin informasi login berikut karena password disimpan dalam bentuk terenkripsi.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyIssuedCredential}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-50 whitespace-nowrap"
              >
                {copiedCred ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCred ? 'Disalin' : 'Salin Info Login'}
              </button>
              <button
                type="button"
                onClick={() => setIssuedCred(null)}
                aria-label="Tutup"
                className="p-1.5 text-emerald-700 hover:text-emerald-950 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white border border-emerald-200 rounded-md p-3 text-xs">
            <div>
              <span className="text-[11px] text-slate-500 block">Nama Pemegang Akun</span>
              <strong className="text-slate-900">{issuedCred.fullName}</strong>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Username Login</span>
              <strong className="font-mono-num text-blue-900">{issuedCred.username}</strong>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Password</span>
              <strong className="font-mono-num text-slate-900">
                {issuedCred.password || '(tidak diubah)'}
              </strong>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Email Google (Opsional)</span>
              <strong className="text-slate-700">{issuedCred.email || '-'}</strong>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Personal Account Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-800" />
            <h3 className="text-sm font-semibold text-slate-900">
              {editingId ? 'Edit Akun Personal Input Rapor' : 'Tambah Akun Personal Baru'}
            </h3>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 rounded hover:bg-slate-200"
            >
              <X className="w-3.5 h-3.5" />
              Batal Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Lengkap *
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Contoh: Siti Aminah, S.Pd"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-700">
                Username Login *
              </label>
              <button
                type="button"
                onClick={handleAutoUsername}
                className="text-[11px] font-medium text-blue-800 hover:underline"
              >
                Buat dari Nama
              </button>
            </div>
            <input
              type="text"
              required
              maxLength={40}
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
              placeholder="Contoh: rapor_siti"
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-700">
                {editingId ? 'Password Baru (Opsional)' : 'Password *'}
              </label>
              <button
                type="button"
                onClick={handleGeneratePassword}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-800 hover:underline"
              >
                <RefreshCw className="w-3 h-3" />
                Acak Password
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required={!editingId}
                minLength={editingId && !newPassword ? undefined : 6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={editingId ? 'Kosongkan jika tetap' : 'Min. 6 karakter'}
                className="w-full pl-3 pr-9 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Email Google (Opsional — untuk Login Google Cloud)
            </label>
            <input
              type="email"
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator.rapor@gmail.com"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Status Akun Personal *
            </label>
            <select
              value={accountStatus}
              onChange={(e) => {
                const nextStatus = e.target.value as PersonalAccountStatus;
                setAccountStatus(nextStatus);
                if (nextStatus !== 'walikelas') {
                  setWaliClassName('');
                }
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            >
              {PERSONAL_ACCOUNT_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {accountStatus === 'admin' && (
              <p className="text-[11px] text-indigo-800 leading-snug">
                Status <strong>Admin</strong> membuka semua menu dan hak akses penuh seperti akun
                utama.
              </p>
            )}
          </div>

          {accountStatus === 'walikelas' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kelas / Wali Kelas {allWaliClassOptions.length > 0 ? '*' : '(Opsional)'}
              </label>
              {allWaliClassOptions.length > 0 ? (
                <select
                  required
                  value={waliClassName}
                  onChange={(e) => {
                    const selected = e.target.value;
                    setWaliClassName(selected);
                    if (selected && !fullName.trim()) {
                      const matched = allWaliClassOptions.find(
                        (opt) => opt.className === selected
                      );
                      if (matched?.waliName) {
                        setFullName(matched.waliName);
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                >
                  <option value="">— Pilih kelas wali kelas —</option>
                  {allWaliClassOptions.map((opt) => (
                    <option key={opt.className} value={opt.className}>
                      {opt.waliName
                        ? `${opt.className} — ${opt.waliName}`
                        : opt.className}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  maxLength={30}
                  value={waliClassName}
                  onChange={(e) => setWaliClassName(e.target.value)}
                  placeholder="Contoh: XI-6"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Keterangan / Tugas (Opsional)
            </label>
            <input
              type="text"
              maxLength={160}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contoh: Operator input rapor tingkat XI"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>

          <div className="md:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="accent-blue-800 rounded"
              />
              Akun Aktif (Bisa Login)
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {saving
                ? 'Menyimpan...'
                : editingId
                  ? 'Simpan Perubahan'
                  : 'Buat Akun Personal'}
            </button>
          </div>
        </div>
      </form>

      {/* Existing Personal Accounts Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Daftar Akun Personal Input Data Rapor Jadi ({accounts.length})
          </h3>
          <span className="text-[11px] text-slate-500">
            Hak akses: Input Data Rapor Jadi saja
          </span>
        </div>

        {accounts.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700">
              Belum ada akun personal yang dibuat.
            </p>
            <p className="text-xs text-slate-500">
              Gunakan formulir di atas untuk menambahkan akun khusus Input Data Rapor Jadi.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 w-12 text-center">No</th>
                  <th className="py-3 px-4">Nama Lengkap &amp; Keterangan</th>
                  <th className="py-3 px-4">Username Login</th>
                  <th className="py-3 px-4">Email Google (Cloud)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((acc, idx) => {
                  const isActive = acc.active !== false;
                  const isBusy = busyId === acc.id;
                  const confirmingDelete = confirmDeleteId === acc.id;

                  return (
                    <tr key={acc.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 text-center font-mono-num text-xs text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{acc.fullName}</p>
                        {acc.note && (
                          <p className="text-xs text-slate-500 mt-0.5">{acc.note}</p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono-num text-xs font-semibold text-blue-900">
                          @{acc.username}
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          {acc.hasPassword ? 'Password aktif' : 'Belum ada password'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {acc.email || <span className="text-slate-400">-</span>}
                        <span
                          className={`block text-[11px] font-medium mt-0.5 ${
                            countEntriesForAccount(acc) > 0
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {countEntriesForAccount(acc) > 0
                            ? `${countEntriesForAccount(acc)} entri tersinkron`
                            : 'Belum ada entri di Cloud'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col items-start gap-1.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded border whitespace-nowrap ${getStatusBadgeClasses(
                              normalizePersonalAccountStatus(acc.accountStatus)
                            )}`}
                          >
                            {(() => {
                              const statusNorm = normalizePersonalAccountStatus(acc.accountStatus);
                              const label = getPersonalAccountStatusLabel(statusNorm);
                              if (!label) return 'Belum diatur';
                              if (statusNorm === 'walikelas' && acc.waliClassName) {
                                return `${label} · ${acc.waliClassName}`;
                              }
                              return label;
                            })()}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border ${
                              isActive
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {isActive ? (
                              <>
                                <UserCheck className="w-3 h-3" />
                                Aktif
                              </>
                            ) : (
                              <>
                                <UserX className="w-3 h-3" />
                                Nonaktif
                              </>
                            )}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {confirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleConfirmDelete(acc)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded hover:bg-red-700 disabled:opacity-50"
                            >
                              {isBusy ? 'Menghapus...' : 'Ya, Hapus'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => startEdit(acc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Edit / Reset Password
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleActive(acc)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              {isActive ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(acc.id)}
                              title="Hapus akun"
                              aria-label={`Hapus akun ${acc.fullName}`}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Database of Final Report Entries Submitted by Personal Accounts */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-800 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Database Input &amp; Nilai Akun Personal ({filteredEntries.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Setiap data siswa dan nilai akhir yang diinput akun personal tersimpan otomatis dan sinkron ke menu Pratinjau &amp; Cetak.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onImportPersonalSyncPacket && (
              <button
                type="button"
                onClick={() => {
                  setShowImportPanel((prev) => !prev);
                  setErrorMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                  showImportPanel
                    ? 'text-white bg-blue-800 border-blue-800'
                    : 'text-blue-900 bg-blue-50 border-blue-200 hover:bg-blue-100'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Impor Paket Akun
              </button>
            )}
            {onSyncAllDatabases && (
              <button
                type="button"
                disabled={syncingAll}
                onClick={async () => {
                  setSyncingAll(true);
                  setErrorMsg(null);
                  setNoticeMsg(null);
                  try {
                    const message = await onSyncAllDatabases();
                    setNoticeMsg(message);
                  } catch (err) {
                    setErrorMsg(
                      err instanceof Error ? err.message : 'Gagal menyinkronkan database.'
                    );
                  } finally {
                    setSyncingAll(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-900 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50/60 rounded-md transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                {syncingAll ? 'Menyinkronkan...' : 'Sinkronkan Data'}
              </button>
            )}
            {accounts.length > 0 && (
              <select
                value={effectiveFilterAccountId}
                onChange={(e) => setFilterAccountId(e.target.value)}
                aria-label="Filter Akun Penginput"
                className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
              >
                <option value="ALL">Semua Akun ({entries.length})</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.fullName} (@{acc.username}) — {countEntriesForAccount(acc)} entri
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {showImportPanel && onImportPersonalSyncPacket && (
          <div className="px-5 py-4 border-b border-blue-200 bg-blue-50/60 space-y-3 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-semibold text-blue-950">
                  Impor Data dari Akun Personal (Tanpa Login Google)
                </p>
                <p className="text-blue-900/80">
                  Pilih file <span className="font-mono-num">.json</span> atau tempel Kode Sinkron (<span className="font-mono-num">RSYNC1:...</span>) yang dikirim oleh akun personal seperti <span className="font-mono-num">@tsaniyaturrizqiyyah</span>. Data langsung tersimpan permanen ke database utama &amp; Cloud.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportPanel(false)}
                aria-label="Tutup panel impor"
                className="p-1 text-slate-500 hover:text-slate-800 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-900 bg-white border border-blue-300 rounded-md hover:bg-blue-50 cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                Pilih File Paket (.json)
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setImportingPacket(true);
                    setErrorMsg(null);
                    setNoticeMsg(null);
                    try {
                      if (file.size > 2 * 1024 * 1024) {
                        throw new Error('Ukuran file maksimal 2 MB.');
                      }
                      const raw = await file.text();
                      const packet = parsePersonalSyncInput(raw);
                      const msg = await onImportPersonalSyncPacket(packet);
                      setNoticeMsg(msg);
                      setImportCodeText('');
                      setShowImportPanel(false);
                    } catch (err) {
                      setErrorMsg(
                        err instanceof Error ? err.message : 'Gagal mengimpor file paket sinkron.'
                      );
                    } finally {
                      setImportingPacket(false);
                    }
                  }}
                />
              </label>
              <span className="text-[11px] text-slate-600">atau tempel kode di bawah:</span>
            </div>

            <textarea
              rows={3}
              value={importCodeText}
              onChange={(e) => setImportCodeText(e.target.value)}
              placeholder="Tempel Kode Sinkron (RSYNC1:...) atau isi JSON paket di sini..."
              className="w-full px-3 py-2 text-xs font-mono-num bg-white border border-blue-200 rounded-md focus:outline-none focus:border-blue-700"
            />

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={importingPacket || !importCodeText.trim()}
                onClick={async () => {
                  setImportingPacket(true);
                  setErrorMsg(null);
                  setNoticeMsg(null);
                  try {
                    const packet = parsePersonalSyncInput(importCodeText);
                    const msg = await onImportPersonalSyncPacket(packet);
                    setNoticeMsg(msg);
                    setImportCodeText('');
                    setShowImportPanel(false);
                  } catch (err) {
                    setErrorMsg(
                      err instanceof Error ? err.message : 'Gagal mengimpor kode sinkron.'
                    );
                  } finally {
                    setImportingPacket(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {importingPacket ? 'Mengimpor...' : 'Impor & Simpan Permanen'}
              </button>
            </div>
          </div>
        )}

        {filteredEntries.length === 0 ? (
          <div className="p-8 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700">
              Belum ada data rapor yang diinput oleh akun personal.
            </p>
            <p className="text-xs text-slate-500">
              Saat akun personal menyimpan siswa atau nilai akhir rapor, rekaman lengkapnya akan tampil di sini dan siap dicetak di Pratinjau &amp; Cetak.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredEntries.map((entry) => {
              const isExpanded = expandedEntryId === entry.id;
              const subEntries = entry.subjectEntries ?? [];
              const formattedDate = entry.updatedAt
                ? new Date(entry.updatedAt).toLocaleString('id-ID', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })
                : '-';

              return (
                <div key={entry.id} className="p-4 space-y-3 hover:bg-slate-50/40">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900">
                          {entry.studentName}
                        </span>
                        <span className="text-xs font-mono-num text-slate-500">
                          NIS {entry.nis}
                          {entry.nisn ? ` / NISN ${entry.nisn}` : ''}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 rounded">
                          Kelas {entry.kelas}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        Diinput oleh <span className="font-medium text-slate-800">{entry.accountName}</span>{' '}
                        (<span className="font-mono-num">@{entry.accountUsername}</span>) ·{' '}
                        <span className="font-semibold text-blue-900">
                          {entry.filledSubjectsCount} mapel terisi
                        </span>
                        {entry.averageFinalScore !== undefined && (
                          <>
                            {' '}
                            · Rata-rata{' '}
                            <span className="font-mono-num font-semibold text-emerald-800">
                              {entry.averageFinalScore.toFixed(2)}
                            </span>
                          </>
                        )}
                        {' '}· {formattedDate}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedEntryId(isExpanded ? null : entry.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            Tutup Rincian
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            Lihat Nilai ({subEntries.length || entry.filledSubjectsCount})
                          </>
                        )}
                      </button>

                      {onOpenFinalReport && (
                        <button
                          type="button"
                          onClick={() => onOpenFinalReport(entry.studentId, entry.kelas)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit Rapor
                        </button>
                      )}

                      {onOpenPrintPreview && (
                        <button
                          type="button"
                          onClick={() => onOpenPrintPreview(entry.studentId, entry.kelas)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Pratinjau &amp; Cetak
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-3 text-xs">
                      {subEntries.length > 0 ? (
                        <div className="overflow-x-auto bg-white border border-slate-200 rounded">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                                <th className="py-2 px-3 w-10 text-center">No</th>
                                <th className="py-2 px-3">Mata Pelajaran</th>
                                <th className="py-2 px-3 w-24 text-center">Nilai Akhir</th>
                                <th className="py-2 px-3">Capaian Kompetensi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {subEntries.map((sub, sIdx) => (
                                <tr key={sub.subjectId}>
                                  <td className="py-2 px-3 text-center font-mono-num text-slate-500">
                                    {sIdx + 1}
                                  </td>
                                  <td className="py-2 px-3 font-medium text-slate-900">
                                    {sub.subjectName}
                                  </td>
                                  <td className="py-2 px-3 text-center font-mono-num font-semibold text-blue-900">
                                    {sub.finalScore !== undefined ? sub.finalScore : '-'}
                                  </td>
                                  <td className="py-2 px-3 text-slate-700 whitespace-pre-line">
                                    {sub.competencyNote || '-'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500">
                          Rincian per mata pelajaran tersedia langsung pada menu Pratinjau &amp; Cetak.
                        </p>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="bg-white border border-slate-200 rounded p-2.5 space-y-1">
                          <p className="font-semibold text-slate-700">Ketidakhadiran &amp; Catatan</p>
                          <p className="text-slate-600">
                            Sakit: <span className="font-mono-num font-semibold">{entry.sakit}</span> hari ·
                            Izin: <span className="font-mono-num font-semibold">{entry.izin}</span> hari ·
                            Tanpa Keterangan:{' '}
                            <span className="font-mono-num font-semibold">{entry.tanpaKeterangan}</span> hari
                          </p>
                          {entry.catatan && (
                            <p className="text-slate-700 pt-1 border-t border-slate-100">
                              Catatan: {entry.catatan}
                            </p>
                          )}
                        </div>

                        {(entry.kokurikuler || (entry.ekstrakurikuler?.length ?? 0) > 0) && (
                          <div className="bg-white border border-slate-200 rounded p-2.5 space-y-1">
                            <p className="font-semibold text-slate-700">Kokurikuler &amp; Ekstrakurikuler</p>
                            {entry.kokurikuler && (
                              <p className="text-slate-700 whitespace-pre-line">{entry.kokurikuler}</p>
                            )}
                            {entry.ekstrakurikuler && entry.ekstrakurikuler.length > 0 && (
                              <ul className="list-disc list-inside text-slate-700 pt-1">
                                {entry.ekstrakurikuler.map((ek, idxEk) => (
                                  <li key={`${ek.name}_${idxEk}`}>
                                    <span className="font-medium">{ek.name}</span>
                                    {ek.description ? `: ${ek.description}` : ''}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
