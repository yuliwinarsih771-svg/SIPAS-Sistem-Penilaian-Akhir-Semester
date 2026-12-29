import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  Globe,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import {
  AdminEmailAccess,
  GoogleSheetLinkConfig,
  SasDatabase,
  SchoolConfig,
  Subject,
} from '../types/sas';
import { DEFAULT_APP_NAME, DEFAULT_SUBJECT_GROUP, getAppName } from '../constants/defaultData';
import { AppsScriptConfig } from '../utils/appsScriptDatabase';
import { AppsScriptDatabaseCard } from './AppsScriptDatabaseCard';
import { GoogleSheetsDatabaseCard } from './GoogleSheetsDatabaseCard';

const PRIMARY_ADMIN_EMAIL = 'yuliwinarsih771@guru.sma.belajar.id';

interface SettingsViewProps {
  database: SasDatabase;
  onUpdateSchool: (school: SchoolConfig) => void;
  onSaveSchoolNow?: (school: SchoolConfig) => Promise<void> | void;
  onUpdateSubjects: (subjects: Subject[]) => void;
  onSaveSubjectsNow?: (subjects: Subject[]) => Promise<void> | void;
  onRestoreDatabase: (db: SasDatabase) => Promise<void> | void;
  onResetDefault: () => void;
  googleSheetConfig?: GoogleSheetLinkConfig | null;
  appsScriptConfig?: AppsScriptConfig | null;
  onAppsScriptConfigChange?: (next: AppsScriptConfig | null) => void;
  isCloudMode?: boolean;
  onSaveGoogleSheetConfig?: (config: GoogleSheetLinkConfig | null) => Promise<void> | void;
  adminEmailInvites?: AdminEmailAccess[];
  isPrimaryAdmin?: boolean;
  canManageAdmins?: boolean;
  currentUserEmail?: string;
  onAddAdminEmail?: (email: string, label: string) => Promise<void>;
  onRemoveAdminEmail?: (email: string) => Promise<void>;
}

export function SettingsView({
  database,
  onUpdateSchool,
  onSaveSchoolNow,
  onUpdateSubjects,
  onSaveSubjectsNow,
  onRestoreDatabase,
  onResetDefault,
  googleSheetConfig,
  appsScriptConfig = null,
  onAppsScriptConfigChange,
  isCloudMode = false,
  onSaveGoogleSheetConfig,
  adminEmailInvites = [],
  isPrimaryAdmin = false,
  canManageAdmins = false,
  currentUserEmail = '',
  onAddAdminEmail,
  onRemoveAdminEmail,
}: SettingsViewProps) {
  const hasFullAdminAccess = canManageAdmins || isPrimaryAdmin;
  const { school, subjects } = database;
  const currentAppName = getAppName(school.appName);
  const [draftAppName, setDraftAppName] = useState(currentAppName);
  const [savingAppName, setSavingAppName] = useState(false);
  const [appNameFeedback, setAppNameFeedback] = useState<string | null>(null);
  const [appNameError, setAppNameError] = useState<string | null>(null);
  const [savingSchool, setSavingSchool] = useState(false);
  const [schoolFeedback, setSchoolFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjGroup, setNewSubjGroup] = useState(DEFAULT_SUBJECT_GROUP);
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminLabel, setNewAdminLabel] = useState('');
  const [adminAccessLoading, setAdminAccessLoading] = useState(false);
  const [adminAccessError, setAdminAccessError] = useState<string | null>(null);
  const [copiedAppLink, setCopiedAppLink] = useState(false);

  useEffect(() => {
    setDraftAppName(currentAppName);
  }, [currentAppName]);

  async function handleSaveAppNameSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = draftAppName.trim();
    if (!trimmed) {
      setAppNameError('Nama aplikasi tidak boleh kosong.');
      return;
    }
    const nextName = trimmed.slice(0, 60);
    setSavingAppName(true);
    setAppNameError(null);
    setAppNameFeedback(null);
    try {
      const nextSchool: SchoolConfig = { ...school, appName: nextName };
      if (onSaveSchoolNow) {
        await onSaveSchoolNow(nextSchool);
      } else {
        onUpdateSchool(nextSchool);
      }
      setDraftAppName(nextName);
      setAppNameFeedback(`Nama aplikasi berhasil diubah menjadi "${nextName}".`);
    } catch (err) {
      setAppNameError(err instanceof Error ? err.message : 'Gagal menyimpan nama aplikasi.');
    } finally {
      setSavingAppName(false);
    }
  }

  async function handleResetAppName() {
    setSavingAppName(true);
    setAppNameError(null);
    setAppNameFeedback(null);
    try {
      const nextSchool: SchoolConfig = { ...school, appName: DEFAULT_APP_NAME };
      if (onSaveSchoolNow) {
        await onSaveSchoolNow(nextSchool);
      } else {
        onUpdateSchool(nextSchool);
      }
      setDraftAppName(DEFAULT_APP_NAME);
      setAppNameFeedback(`Nama aplikasi dikembalikan ke "${DEFAULT_APP_NAME}".`);
    } catch (err) {
      setAppNameError(err instanceof Error ? err.message : 'Gagal mereset nama aplikasi.');
    } finally {
      setSavingAppName(false);
    }
  }

  async function handleSaveSchoolClick() {
    setSavingSchool(true);
    setSchoolFeedback(null);
    try {
      if (onSaveSchoolNow) {
        await onSaveSchoolNow(school);
      } else {
        onUpdateSchool(school);
      }
      setSchoolFeedback({
        type: 'success',
        text: `Identitas sekolah & Kepala Sekolah (${school.kepalaSekolahNama || '-'}) berhasil disimpan.`,
      });
    } catch (err) {
      setSchoolFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan identitas sekolah.',
      });
    } finally {
      setSavingSchool(false);
    }
  }

  function handleAddSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!newSubjName.trim()) return;
    const id = `mapel_${Date.now()}`;
    onUpdateSubjects([
      ...subjects,
      {
        id,
        name: newSubjName.trim(),
        group: newSubjGroup.trim() || DEFAULT_SUBJECT_GROUP,
        order: subjects.length + 1,
        teacherUsername: `guru_${subjects.length + 1}`,
        teacherName: '',
        teacherNip: '',
      },
    ]);
    setNewSubjName('');
  }

  function moveSubject(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= subjects.length) return;
    const next = [...subjects];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onUpdateSubjects(next.map((s, idx) => ({ ...s, order: idx + 1 })));
  }

  function updateSubjectField(id: string, field: 'name' | 'group', value: string) {
    onUpdateSubjects(subjects.map((s) => (s.id === id ? { ...s, [field]: value } : s)));
  }

  const [savingSubjects, setSavingSubjects] = useState(false);
  const [subjectsFeedback, setSubjectsFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  async function handleSaveSubjectsListClick() {
    setSavingSubjects(true);
    setSubjectsFeedback(null);
    try {
      if (onSaveSubjectsNow) {
        await onSaveSubjectsNow(subjects);
      } else {
        onUpdateSubjects(subjects);
      }
      setSubjectsFeedback({
        type: 'success',
        message: 'Daftar mata pelajaran berhasil disimpan ke database.',
      });
    } catch (err) {
      setSubjectsFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan daftar mata pelajaran.',
      });
    } finally {
      setSavingSubjects(false);
    }
  }

  function removeSubject(id: string) {
    onUpdateSubjects(subjects.filter((s) => s.id !== id));
  }

  function handleExportJson() {
    const json = JSON.stringify(database, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeBrand = currentAppName.replace(/[^a-zA-Z0-9_-]/g, '_') || DEFAULT_APP_NAME;
    a.download = `Cadangan_${safeBrand}_${school.kelas.replace(/\s+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImportJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as SasDatabase;
        if (parsed && parsed.school && Array.isArray(parsed.subjects) && Array.isArray(parsed.students)) {
          onRestoreDatabase(parsed);
          setStatusMessage('Cadangan data berhasil dipulihkan.');
        } else {
          setStatusMessage('Format file JSON tidak sesuai.');
        }
      } catch {
        setStatusMessage('Gagal membaca file JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function handleCopyAppLink() {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedAppLink(true);
      window.setTimeout(() => setCopiedAppLink(false), 2200);
    } catch {
      setStatusMessage(`Salin tautan aplikasi: ${window.location.origin}`);
    }
  }

  async function handleAddAdminEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!onAddAdminEmail) return;
    setAdminAccessError(null);
    setAdminAccessLoading(true);
    try {
      await onAddAdminEmail(newAdminEmail, newAdminLabel);
      setNewAdminEmail('');
      setNewAdminLabel('');
      setStatusMessage('Email Co-Admin berhasil ditambahkan ke akses 1 database Firebase.');
    } catch (err) {
      setAdminAccessError(
        err instanceof Error ? err.message : 'Gagal menambahkan email Co-Admin.'
      );
    } finally {
      setAdminAccessLoading(false);
    }
  }

  async function handleRemoveAdminEmailClick(email: string) {
    if (!onRemoveAdminEmail) return;
    setAdminAccessError(null);
    setAdminAccessLoading(true);
    try {
      await onRemoveAdminEmail(email);
      setStatusMessage(`Akses Co-Admin untuk ${email} telah dicabut.`);
    } catch (err) {
      setAdminAccessError(err instanceof Error ? err.message : 'Gagal menghapus akses Co-Admin.');
    } finally {
      setAdminAccessLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {statusMessage && (
        <div className="p-3 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md">
          {statusMessage}
        </div>
      )}

      {/* Application Name / Brand Customizer */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Pencil className="w-4 h-4 text-blue-800 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">Ubah Nama Aplikasi</h3>
            </div>
            <p className="text-xs text-slate-500">
              Ubah nama utama aplikasi (bawaan: <strong>{DEFAULT_APP_NAME}</strong>) yang tampil di
              sidebar, halaman masuk, portal guru/wali kelas, dan judul tab browser.
            </p>
          </div>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Saat ini: <strong className="text-slate-900">{currentAppName}</strong>
          </span>
        </div>

        <form onSubmit={handleSaveAppNameSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          <div className="flex-1 min-w-0">
            <label htmlFor="app-name-input" className="block text-xs font-medium text-slate-600 mb-1">
              Nama Aplikasi
            </label>
            <input
              id="app-name-input"
              type="text"
              maxLength={60}
              required
              value={draftAppName}
              onChange={(e) => {
                setDraftAppName(e.target.value);
                if (appNameError) setAppNameError(null);
              }}
              placeholder="Contoh: E-Rapor SMAN 2 atau RaporSAS"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={savingAppName}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {savingAppName ? 'Menyimpan...' : 'Simpan Nama Aplikasi'}
            </button>
            {currentAppName !== DEFAULT_APP_NAME && (
              <button
                type="button"
                disabled={savingAppName}
                onClick={handleResetAppName}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset ke {DEFAULT_APP_NAME}
              </button>
            )}
          </div>
        </form>

        {appNameError && (
          <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {appNameError}
          </p>
        )}
        {appNameFeedback && (
          <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
            {appNameFeedback}
          </p>
        )}
      </div>

      {/* School & Period Config */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Identitas Sekolah &amp; Periode</h3>
            <p className="text-xs text-slate-500">
              Informasi ini tampil pada bagian atas dan tanda tangan lembar laporan cetak.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveSchoolClick()}
            disabled={savingSchool}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSchool ? 'Menyimpan...' : 'Simpan Identitas Sekolah'}
          </button>
        </div>

        {schoolFeedback && (
          <p
            className={`text-xs font-medium rounded-md border px-3 py-2 ${
              schoolFeedback.type === 'error'
                ? 'text-red-700 bg-red-50 border-red-200'
                : 'text-emerald-800 bg-emerald-50 border-emerald-200'
            }`}
          >
            {schoolFeedback.text}
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Nama Sekolah</label>
            <input
              type="text"
              value={school.namaSekolah}
              onChange={(e) => onUpdateSchool({ ...school, namaSekolah: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">Alamat Sekolah</label>
            <input
              type="text"
              value={school.alamatSekolah}
              onChange={(e) => onUpdateSchool({ ...school, alamatSekolah: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Kelas</label>
            <input
              type="text"
              value={school.kelas}
              onChange={(e) => onUpdateSchool({ ...school, kelas: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Fase</label>
            <input
              type="text"
              value={school.fase}
              onChange={(e) => onUpdateSchool({ ...school, fase: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Semester</label>
            <input
              type="text"
              value={school.semester}
              onChange={(e) => onUpdateSchool({ ...school, semester: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Tahun Pelajaran
            </label>
            <input
              type="text"
              value={school.tahunPelajaran}
              onChange={(e) => onUpdateSchool({ ...school, tahunPelajaran: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Kota &amp; Tanggal Rapor
            </label>
            <input
              type="text"
              value={school.kotaTanggal}
              onChange={(e) => onUpdateSchool({ ...school, kotaTanggal: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Acuan KKTP / KKM
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={school.kkmDefault}
              onChange={(e) =>
                onUpdateSchool({
                  ...school,
                  kkmDefault: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                })
              }
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nama Wali Kelas
            </label>
            <input
              type="text"
              value={school.waliKelasNama}
              onChange={(e) => onUpdateSchool({ ...school, waliKelasNama: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              NIP Wali Kelas
            </label>
            <input
              type="text"
              value={school.waliKelasNip}
              onChange={(e) => onUpdateSchool({ ...school, waliKelasNip: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nama Kepala Sekolah
            </label>
            <input
              type="text"
              value={school.kepalaSekolahNama}
              onChange={(e) => onUpdateSchool({ ...school, kepalaSekolahNama: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              NIP Kepala Sekolah
            </label>
            <input
              type="text"
              value={school.kepalaSekolahNip}
              onChange={(e) => onUpdateSchool({ ...school, kepalaSekolahNip: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
        </div>
      </div>

      {/* Subject List Manager */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Daftar Mata Pelajaran ({subjects.length})
            </h3>
            <p className="text-xs text-slate-500">
              Atur urutan, nama mata pelajaran, dan kelompok mapel pada rapor.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveSubjectsListClick()}
            disabled={savingSubjects}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSubjects ? 'Menyimpan...' : 'Simpan Daftar Mapel'}
          </button>
        </div>

        {subjectsFeedback && (
          <div
            className={`p-2.5 text-xs font-medium rounded-md border ${
              subjectsFeedback.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}
          >
            {subjectsFeedback.message}
          </div>
        )}

        <form onSubmit={handleAddSubject} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <input
              type="text"
              value={newSubjName}
              onChange={(e) => setNewSubjName(e.target.value)}
              placeholder="Nama Mata Pelajaran baru..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div className="md:col-span-5">
            <input
              type="text"
              value={newSubjGroup}
              onChange={(e) => setNewSubjGroup(e.target.value)}
              placeholder="Kelompok Mapel (misal: A. Kelompok Mata Pelajaran Umum)"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Mapel
            </button>
          </div>
        </form>

        <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
          {subjects.map((subj, idx) => (
            <div
              key={subj.id}
              className="p-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5 hover:bg-slate-50/70"
            >
              <span className="w-7 text-center font-mono-num text-xs text-slate-500 shrink-0">
                {idx + 1}
              </span>
              <input
                type="text"
                value={subj.name}
                onChange={(e) => updateSubjectField(subj.id, 'name', e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-sm border border-slate-200 rounded focus:outline-none focus:border-blue-700"
              />
              <input
                type="text"
                value={subj.group}
                onChange={(e) => updateSubjectField(subj.id, 'group', e.target.value)}
                className="sm:w-64 px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:border-blue-700 text-slate-600"
              />
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => moveSubject(idx, -1)}
                  disabled={idx === 0}
                  title="Pindah ke atas"
                  className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveSubject(idx, 1)}
                  disabled={idx === subjects.length - 1}
                  title="Pindah ke bawah"
                  className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeSubject(subj.id)}
                  title="Hapus mapel"
                  className="p-1.5 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* One-to-Many Firebase Multi-Device & Co-Admin Access */}
      {isCloudMode && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-blue-800 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Akses Multi-Perangkat &amp; Multi-Admin (Firebase Satu-ke-Banyak)
                </h3>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Seluruh perangkat terhubung ke <strong>1 database Firebase Cloud yang sama</strong>.
                Perangkat lain tidak perlu membuat database baru—cukup buka link aplikasi di bawah
                lalu pilih <strong>Masuk via Google</strong>.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md whitespace-nowrap shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-800" />
              1 Database Cloud Terpusat
            </span>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Link Aplikasi untuk Perangkat Lain
              </p>
              <p className="text-xs font-mono-num text-slate-800 truncate">
                {typeof window !== 'undefined' ? window.location.origin : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyAppLink}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              {copiedAppLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  Link Disalin
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Salin Link Aplikasi
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 border border-slate-200 rounded-md space-y-1">
              <p className="font-semibold text-slate-800">Admin Utama (Pemilik Database)</p>
              <p className="font-mono-num text-slate-600 break-all">{PRIMARY_ADMIN_EMAIL}</p>
            </div>
            <div className="p-3 border border-slate-200 rounded-md space-y-1">
              <p className="font-semibold text-slate-800">Akses Guru Mapel &amp; Wali Kelas</p>
              <p className="text-slate-600 leading-relaxed">
                Daftarkan Email Google masing-masing di tab <strong>Akun Guru Mapel</strong> atau{' '}
                <strong>Akun Wali Kelas</strong> agar langsung masuk ke data kelasnya di perangkat
                apa saja.
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div>
              <h4 className="text-xs font-semibold text-slate-800">
                Email Co-Admin / Operator Lintas Perangkat
              </h4>
              <p className="text-xs text-slate-500">
                Tambahkan akun Google lain (misal perangkat laptop sekolah atau operator) agar ikut
                memiliki hak akses penuh Admin (setara pemegang akun utama) ke seluruh data dan
                pengelolaan Admin.
              </p>
            </div>

            {hasFullAdminAccess && onAddAdminEmail ? (
              <>
                {adminAccessError && (
                  <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
                    {adminAccessError}
                  </div>
                )}

                <form
                  onSubmit={handleAddAdminEmailSubmit}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2.5"
                >
                  <div className="md:col-span-5">
                    <input
                      type="email"
                      required
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="email.operator@guru.sma.belajar.id"
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <input
                      type="text"
                      value={newAdminLabel}
                      onChange={(e) => setNewAdminLabel(e.target.value)}
                      placeholder="Keterangan (misal: Operator / Laptop Sekolah)"
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <button
                      type="submit"
                      disabled={adminAccessLoading}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Tambah Co-Admin
                    </button>
                  </div>
                </form>

                {adminEmailInvites.length > 0 ? (
                  <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                    {adminEmailInvites.map((item) => (
                      <div
                        key={item.email}
                        className="p-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <div className="min-w-0">
                            <p className="font-mono-num font-medium text-slate-800 truncate">
                              {item.email}
                            </p>
                            {item.label && (
                              <p className="text-[11px] text-slate-500 truncate">{item.label}</p>
                            )}
                          </div>
                        </div>
                        {onRemoveAdminEmail && (
                          <button
                            type="button"
                            disabled={adminAccessLoading}
                            onClick={() => handleRemoveAdminEmailClick(item.email)}
                            title="Cabut akses Co-Admin"
                            className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-40 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Belum ada Co-Admin tambahan. Saat ini hanya Admin Utama yang memiliki akses
                    penuh Admin.
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-3">
                Anda masuk sebagai Co-Admin ({currentUserEmail || '-'}) ke database Cloud terpusat.
                Penambahan atau pencabutan daftar Co-Admin hanya dapat dilakukan oleh Admin Utama (
                {PRIMARY_ADMIN_EMAIL}).
              </p>
            )}
          </div>
        </div>
      )}

      {/* Google Sheets Database via Apps Script (Auto-Sync 11 Tab) */}
      {onAppsScriptConfigChange && (
        <AppsScriptDatabaseCard
          database={database}
          config={appsScriptConfig}
          onConfigChange={onAppsScriptConfigChange}
          onRestoreDatabase={onRestoreDatabase}
        />
      )}

      {/* Google Sheets Database (OAuth Langsung) */}
      <GoogleSheetsDatabaseCard
        database={database}
        onRestoreDatabase={onRestoreDatabase}
        sheetConfig={googleSheetConfig}
        isCloudMode={isCloudMode}
        onSaveSheetConfig={onSaveGoogleSheetConfig}
      />

      {/* Backup & Reset */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Cadangan Data JSON &amp; Reset</h3>
          <p className="text-xs text-slate-500">
            Selain sinkronisasi Google Sheets &amp; Cloud, Anda dapat mengunduh file JSON sebagai
            cadangan offline atau pindah perangkat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh JSON
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportJson}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
          >
            <Upload className="w-3.5 h-3.5" />
            Pulihkan JSON
          </button>

          {confirmReset ? (
            <button
              type="button"
              onClick={() => {
                onResetDefault();
                setConfirmReset(false);
                setStatusMessage('Data dikembalikan ke contoh bawaan.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-600 rounded-md hover:bg-red-700"
            >
              Konfirmasi Reset Data
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Contoh Awal
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
