import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { GoogleSheetLinkConfig, SasDatabase, SchoolConfig, Subject } from '../types/sas';
import { DEFAULT_SUBJECT_GROUP } from '../constants/defaultData';
import { GoogleSheetsDatabaseCard } from './GoogleSheetsDatabaseCard';

interface SettingsViewProps {
  database: SasDatabase;
  onUpdateSchool: (school: SchoolConfig) => void;
  onUpdateSubjects: (subjects: Subject[]) => void;
  onRestoreDatabase: (db: SasDatabase) => Promise<void> | void;
  onResetDefault: () => void;
  googleSheetConfig?: GoogleSheetLinkConfig | null;
  isCloudMode?: boolean;
  onSaveGoogleSheetConfig?: (config: GoogleSheetLinkConfig | null) => Promise<void> | void;
}

export function SettingsView({
  database,
  onUpdateSchool,
  onUpdateSubjects,
  onRestoreDatabase,
  onResetDefault,
  googleSheetConfig,
  isCloudMode = false,
  onSaveGoogleSheetConfig,
}: SettingsViewProps) {
  const { school, subjects } = database;
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjGroup, setNewSubjGroup] = useState(DEFAULT_SUBJECT_GROUP);
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  function removeSubject(id: string) {
    onUpdateSubjects(subjects.filter((s) => s.id !== id));
  }

  function handleExportJson() {
    const json = JSON.stringify(database, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Cadangan_RaporSAS_${school.kelas.replace(/\s+/g, '_')}.json`;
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

  return (
    <div className="space-y-6">
      {statusMessage && (
        <div className="p-3 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md">
          {statusMessage}
        </div>
      )}

      {/* School & Period Config */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Identitas Sekolah &amp; Periode</h3>
          <p className="text-xs text-slate-500">
            Informasi ini tampil pada bagian atas dan tanda tangan lembar laporan cetak.
          </p>
        </div>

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
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Daftar Mata Pelajaran ({subjects.length})
          </h3>
          <p className="text-xs text-slate-500">
            Atur urutan, nama mata pelajaran, dan kelompok mapel pada rapor.
          </p>
        </div>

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

      {/* Google Sheets Database */}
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
