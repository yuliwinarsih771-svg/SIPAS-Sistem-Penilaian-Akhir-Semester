import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  FilePlus2,
  Loader2,
  LogOut,
  Minus,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Send,
  Shield,
  Type,
  UserPlus,
} from 'lucide-react';
import {
  DEFAULT_REPORT_FONT_SIZE,
  REPORT_FONT_SIZE_OPTIONS,
  getAppName,
  normalizeReportFontSize,
  normalizeStudentEnrollmentForRapor,
  resolveRaporAkhirSubjects,
} from '../constants/defaultData';
import {
  InputRaporEntry,
  PrintOptions,
  SchoolClass,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';
import { AppBrandLogo } from './AppBrandLogo';
import { FinalReportInputView } from './FinalReportInputView';
import { PrintableFinalReportSheet } from './PrintableFinalReportSheet';
import {
  buildPersonalSyncPacket,
  encodePersonalSyncCode,
  savePersonalLocalBackup,
} from '../utils/personalSyncPacket';

interface InputRaporPortalViewProps {
  accountId?: string;
  username: string;
  email?: string;
  displayName: string;
  school: SchoolConfig;
  classes?: SchoolClass[];
  printOptions: PrintOptions;
  subjects: Subject[];
  students: Student[];
  waliKelasAccounts?: WaliKelasAccount[];
  inputRaporEntries?: InputRaporEntry[];
  onCreateStudentReport: (studentData: Omit<Student, 'id'>) => Promise<Student>;
  onSaveExistingStudent: (updated: Student) => Promise<void>;
  onSyncNow?: () => Promise<string>;
  onSignOut: () => void;
}

function sanitizeFileSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

export function InputRaporPortalView({
  accountId,
  username,
  email,
  displayName,
  school,
  classes = [],
  printOptions,
  subjects,
  students,
  waliKelasAccounts = [],
  inputRaporEntries = [],
  onCreateStudentReport,
  onSaveExistingStudent,
  onSyncNow,
  onSignOut,
}: InputRaporPortalViewProps) {
  const [portalTab, setPortalTab] = useState<'rapor' | 'input'>(() =>
    students.length > 0 ? 'rapor' : 'input'
  );
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => students[0]?.id ?? '');
  const [printScope, setPrintScope] = useState<'single' | 'all'>('single');
  const [startPageNo, setStartPageNo] = useState<number>(1);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [syncingData, setSyncingData] = useState(false);
  const [copiedSyncCode, setCopiedSyncCode] = useState(false);
  const [syncPacketTick, setSyncPacketTick] = useState(0);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [printBlockedHint, setPrintBlockedHint] = useState(false);
  const hasCustomizedOptionsRef = useRef(false);
  const [localPrintOptions, setLocalPrintOptions] = useState<PrintOptions>(() => ({
    ...printOptions,
    reportFormat: 'rapor_akhir',
  }));
  const [inputExternalTarget, setInputExternalTarget] = useState<{
    mode: 'new' | 'existing';
    studentId?: string;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    if (hasCustomizedOptionsRef.current) return;
    setLocalPrintOptions({
      ...printOptions,
      reportFormat: 'rapor_akhir',
    });
  }, [
    printOptions.showOverallAverageRow,
    printOptions.showQrSignatures,
    printOptions.showParentSignLine,
    printOptions.paperSize,
    printOptions.fontSize,
  ]);

  const effectiveSubjects = useMemo(() => resolveRaporAkhirSubjects(subjects), [subjects]);

  const effectiveStudents = useMemo(
    () =>
      students.map((s) =>
        normalizeStudentEnrollmentForRapor(s, subjects, effectiveSubjects)
      ),
    [students, subjects, effectiveSubjects]
  );

  const availableClasses = useMemo(() => {
    const byLower = new Map<string, string>();
    const add = (raw?: string) => {
      const cleaned = (raw ?? '').trim();
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (!byLower.has(key)) byLower.set(key, cleaned);
    };
    add(school.kelas);
    for (const c of school.classes ?? []) add(c);
    for (const cls of classes) add(cls.name);
    for (const st of effectiveStudents) add(st.kelas);
    for (const w of waliKelasAccounts) add(w.className);
    for (const e of inputRaporEntries) add(e.kelas);
    return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
  }, [school.kelas, school.classes, classes, effectiveStudents, waliKelasAccounts, inputRaporEntries]);

  const classStudents = useMemo(() => {
    if (selectedClass === 'ALL') return effectiveStudents;
    const targetCls = selectedClass.trim().toLowerCase();
    return effectiveStudents.filter(
      (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetCls
    );
  }, [effectiveStudents, selectedClass, school.kelas]);

  useEffect(() => {
    if (classStudents.length === 0) return;
    if (!selectedStudentId || !classStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(classStudents[0].id);
    }
  }, [classStudents, selectedStudentId]);

  const selectedStudent =
    classStudents.find((s) => s.id === selectedStudentId) ?? classStudents[0] ?? effectiveStudents[0];
  const sheetsToRender =
    printScope === 'all' ? classStudents : selectedStudent ? [selectedStudent] : [];

  const currentFontSize = normalizeReportFontSize(localPrintOptions.fontSize);
  const appName = getAppName(school.appName);

  function updateLocalPrintOptions(updater: (prev: PrintOptions) => PrintOptions) {
    hasCustomizedOptionsRef.current = true;
    setLocalPrintOptions((prev) => ({
      ...updater(prev),
      reportFormat: 'rapor_akhir',
    }));
  }

  function handleChangeFontSize(nextSize: number) {
    updateLocalPrintOptions((prev) => ({
      ...prev,
      fontSize: normalizeReportFontSize(nextSize),
    }));
  }

  function buildExportFilename(): string {
    if (printScope === 'single' && selectedStudent) {
      return `Rapor_${sanitizeFileSegment(selectedStudent.name, 'Siswa')}_${sanitizeFileSegment(
        selectedStudent.kelas || school.kelas,
        'Kelas'
      )}.pdf`;
    }
    const scopeLabel =
      selectedClass === 'ALL'
        ? 'Semua_Kelas'
        : `Kelas_${sanitizeFileSegment(selectedClass, 'Semua')}`;
    return `Rapor_${scopeLabel}.pdf`;
  }

  function handlePrint() {
    setActionError(null);
    setActionNotice(null);
    setPrintBlockedHint(false);

    const prevTitle = document.title;
    document.title = buildExportFilename().replace(/\.pdf$/i, '');

    let beforePrintFired = false;
    const handleBeforePrint = () => {
      beforePrintFired = true;
    };
    const handleAfterPrint = () => {
      document.title = prevTitle;
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    try {
      window.print();
    } catch {
      document.title = prevTitle;
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      setPrintBlockedHint(true);
      return;
    }

    window.setTimeout(() => {
      if (!beforePrintFired) {
        document.title = prevTitle;
        window.removeEventListener('beforeprint', handleBeforePrint);
        window.removeEventListener('afterprint', handleAfterPrint);
        setPrintBlockedHint(true);
      }
    }, 450);
  }

  async function handleSavePdf() {
    if (sheetsToRender.length === 0 || exportingPdf) {
      if (sheetsToRender.length === 0) {
        setActionError('Tidak ada data siswa yang siap diunduh sebagai PDF.');
      }
      return;
    }

    setExportingPdf(true);
    setActionError(null);
    setActionNotice(null);
    setPrintBlockedHint(false);

    try {
      const { exportVectorReportPdf } = await import('../utils/vectorPdfExport');
      const fileName = buildExportFilename();
      const totalPages = exportVectorReportPdf({
        students: sheetsToRender,
        school,
        subjects: effectiveSubjects,
        printOptions: { ...localPrintOptions, reportFormat: 'rapor_akhir' },
        waliKelasAccounts,
        startPageNumber: startPageNo,
        fileName,
      });
      setActionNotice(
        `File PDF vektor "${fileName}" (${totalPages} halaman ${localPrintOptions.paperSize}) berhasil diunduh.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? `Gagal membuat file PDF: ${err.message}` : 'Gagal membuat file PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  function handleEditStudent(studentId?: string) {
    setInputExternalTarget({
      mode: 'existing',
      studentId: studentId || selectedStudent?.id,
      nonce: Date.now(),
    });
    setPortalTab('input');
  }

  function handleCreateNewStudent() {
    setInputExternalTarget({
      mode: 'new',
      nonce: Date.now(),
    });
    setPortalTab('input');
  }

  const syncPacket = useMemo(
    () =>
      buildPersonalSyncPacket({
        accountId,
        username,
        displayName,
        students,
        subjects: effectiveSubjects,
        inputRaporEntries,
      }),
    [accountId, username, displayName, students, effectiveSubjects, inputRaporEntries, syncPacketTick]
  );

  function handleDownloadSyncPacket() {
    setActionError(null);
    setActionNotice(null);
    if (syncPacket.students.length === 0 && syncPacket.inputRaporEntries.length === 0) {
      setActionError('Belum ada data siswa/rapor untuk dikirim. Simpan minimal 1 siswa terlebih dahulu.');
      return;
    }
    const json = JSON.stringify(syncPacket, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeUser = sanitizeFileSegment(username, 'operator');
    const fileName = `raporsas-sync-${safeUser}.json`;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setActionNotice(
      `Paket "${fileName}" (${syncPacket.students.length} siswa) berhasil diunduh. Kirim file ini ke Admin untuk diimpor di menu Akun Input Rapor.`
    );
  }

  async function handleCopySyncCode() {
    setActionError(null);
    setActionNotice(null);
    if (syncPacket.students.length === 0 && syncPacket.inputRaporEntries.length === 0) {
      setActionError('Belum ada data siswa/rapor untuk disalin. Simpan minimal 1 siswa terlebih dahulu.');
      return;
    }
    try {
      const code = encodePersonalSyncCode(syncPacket);
      await navigator.clipboard.writeText(code);
      setCopiedSyncCode(true);
      window.setTimeout(() => setCopiedSyncCode(false), 2500);
      setActionNotice(
        `Kode sinkron (${syncPacket.students.length} siswa) berhasil disalin. Kirim ke Admin (mis. via WhatsApp) untuk diimpor di menu Akun Input Rapor.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal menyalin kode otomatis. Gunakan tombol Unduh Paket (.json).'
      );
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col print:block print:min-h-0 print:bg-white">
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <AppBrandLogo
              appName={appName}
              logoUrl={school.appLogoUrl}
              logoPreset={school.appLogoPreset}
              logoColor={school.appLogoColor}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 truncate">
                  {appName}
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded">
                  <FilePlus2 className="w-3 h-3" />
                  Input Data Rapor Jadi
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate">
                {school.namaSekolah} · Semester {school.semester} · {school.tahunPelajaran}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-md min-w-0">
              <Shield className="w-3.5 h-3.5 text-blue-800 shrink-0" />
              <div className="min-w-0 text-left">
                <p className="text-xs font-semibold text-slate-900 truncate max-w-[180px]">
                  {displayName}
                </p>
                <p className="text-[11px] font-mono-num text-slate-500 truncate max-w-[180px]">
                  {email || `@${username}`}
                </p>
              </div>
            </div>

            {onSyncNow && (
              <button
                type="button"
                disabled={syncingData}
                onClick={async () => {
                  setSyncingData(true);
                  setActionError(null);
                  setActionNotice(null);
                  try {
                    const msg = await onSyncNow();
                    setActionNotice(msg);
                  } catch (err) {
                    setActionError(
                      err instanceof Error ? err.message : 'Gagal menyinkronkan data.'
                    );
                  } finally {
                    setSyncingData(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingData ? 'animate-spin' : ''}`} />
                {syncingData ? 'Menyinkronkan...' : 'Sinkronkan'}
              </button>
            )}

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1400px] w-full mx-auto p-4 sm:p-6 space-y-4 print:p-0 print:max-w-none print:space-y-0">
        <div className="no-print bg-blue-50/60 border border-blue-200 rounded-lg px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs text-blue-950">
          <div className="min-w-0">
            <p className="font-semibold">
              Akun Personal Input &amp; Tampilan Rapor Jadi (Halaman 1–3)
            </p>
            <p className="text-blue-800">
              Tampilkan lembar Laporan Hasil Belajar (Halaman 1–3) sesuai format resmi sekolah, isi atau perbarui data siswa, dan cetak/unduh PDF rapor.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center p-1 bg-white border border-blue-200 rounded-md">
              <button
                type="button"
                onClick={() => setPortalTab('rapor')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  portalTab === 'rapor'
                    ? 'bg-blue-800 text-white'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Tampilan Rapor (Halaman 1–3)
              </button>
              <button
                type="button"
                onClick={() => setPortalTab('input')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  portalTab === 'input'
                    ? 'bg-blue-800 text-white'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                Input &amp; Edit Data Rapor
              </button>
            </div>

            <span className="font-mono-num text-[11px] font-semibold text-blue-900 bg-white px-2.5 py-1.5 border border-blue-200 rounded shrink-0">
              {students.length} siswa tercatat
            </span>
          </div>
        </div>

        <div
          className={`no-print border rounded-lg px-4 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs ${
            !email
              ? 'bg-amber-50/80 border-amber-200 text-amber-950'
              : 'bg-white border-slate-200 text-slate-700'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            <Send
              className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                !email ? 'text-amber-700' : 'text-blue-700'
              }`}
            />
            <p className="min-w-0">
              <span className="font-semibold">
                {!email
                  ? 'Mode Username Login (Tanpa Google): '
                  : 'Cadangan Kirim Data ke Admin: '}
              </span>
              {!email
                ? `Data (${syncPacket.students.length} siswa siap kirim) tersimpan di sesi ini. Kirim Paket Sinkron atau Kode Sinkron ke Admin agar langsung masuk permanen ke Cloud.`
                : `Anda juga dapat mengunduh file paket atau menyalin kode (${syncPacket.students.length} siswa) untuk dikirim manual ke Admin.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopySyncCode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              {copiedSyncCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  Kode Disalin
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Salin Kode Sinkron
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadSyncPacket}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Paket (.json)
            </button>
          </div>
        </div>

        {actionNotice && (
          <div className="no-print bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5 text-xs font-medium text-emerald-900">
            {actionNotice}
          </div>
        )}
        {actionError && (
          <div className="no-print bg-red-50 border border-red-200 rounded-lg px-4 py-2.5 text-xs font-medium text-red-900">
            {actionError}
          </div>
        )}

        {portalTab === 'rapor' ? (
          students.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700">
                Belum ada data rapor siswa untuk ditampilkan.
              </p>
              <p className="text-xs text-slate-500">
                Silakan tambahkan data siswa melalui menu Input &amp; Edit Data Rapor terlebih dahulu.
              </p>
              <button
                type="button"
                onClick={handleCreateNewStudent}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Input Siswa Baru
              </button>
            </div>
          ) : (
            <div className="space-y-6 print:space-y-0">
              <style media="print">{`
                @page {
                  size: ${localPrintOptions.paperSize === 'F4' ? '215mm 330mm' : 'A4 portrait'};
                }
                .report-sheet {
                  min-height: ${localPrintOptions.paperSize === 'F4' ? '306mm' : '274mm'};
                }
              `}</style>

              <div className="no-print bg-white border border-slate-200 rounded-lg p-4 space-y-4">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      value={selectedClass}
                      onChange={(e) => setSelectedClass(e.target.value)}
                      aria-label="Filter Kelas Rapor"
                      className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                    >
                      <option value="ALL">Semua Kelas ({students.length})</option>
                      {availableClasses.map((cls) => (
                        <option key={cls} value={cls}>
                          Kelas {cls}
                        </option>
                      ))}
                    </select>

                    <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
                      <button
                        type="button"
                        onClick={() => setPrintScope('single')}
                        className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                          printScope === 'single'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Siswa Terpilih
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintScope('all')}
                        className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                          printScope === 'all'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {selectedClass === 'ALL'
                          ? `Semua Siswa (${classStudents.length})`
                          : `Semua Siswa ${selectedClass} (${classStudents.length})`}
                      </button>
                    </div>

                    {printScope === 'single' && selectedStudent && (
                      <select
                        value={selectedStudent.id}
                        onChange={(e) => setSelectedStudentId(e.target.value)}
                        aria-label="Pilih Siswa"
                        className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[230px]"
                      >
                        {classStudents.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.kelas} · {s.nis})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedStudent && (
                      <button
                        type="button"
                        onClick={() => handleEditStudent(selectedStudent.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5 text-blue-800" />
                        Edit Siswa Ini
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleCreateNewStudent}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Siswa Baru
                    </button>

                    <button
                      type="button"
                      onClick={handlePrint}
                      disabled={exportingPdf || sheetsToRender.length === 0}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSavePdf()}
                      disabled={exportingPdf || sheetsToRender.length === 0}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {exportingPdf ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      {exportingPdf ? 'Menyiapkan PDF...' : 'Simpan PDF'}
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localPrintOptions.showOverallAverageRow}
                      onChange={(e) =>
                        updateLocalPrintOptions((prev) => ({
                          ...prev,
                          showOverallAverageRow: e.target.checked,
                        }))
                      }
                      className="accent-blue-800 rounded"
                    />
                    Tampilkan baris Rata-rata Akhir Siswa
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localPrintOptions.showQrSignatures}
                      onChange={(e) =>
                        updateLocalPrintOptions((prev) => ({
                          ...prev,
                          showQrSignatures: e.target.checked,
                        }))
                      }
                      className="accent-blue-800 rounded"
                    />
                    Tampilkan QR Code tanda tangan
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localPrintOptions.showParentSignLine}
                      onChange={(e) =>
                        updateLocalPrintOptions((prev) => ({
                          ...prev,
                          showParentSignLine: e.target.checked,
                        }))
                      }
                      className="accent-blue-800 rounded"
                    />
                    Garis tanda tangan Orang Tua/Wali
                  </label>

                  <div className="inline-flex items-center gap-2">
                    <span className="text-slate-500">Ukuran Kertas:</span>
                    <select
                      value={localPrintOptions.paperSize}
                      onChange={(e) =>
                        updateLocalPrintOptions((prev) => ({
                          ...prev,
                          paperSize: e.target.value as 'A4' | 'F4',
                        }))
                      }
                      className="px-2 py-1 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-700"
                    >
                      <option value="A4">A4 (210 × 297 mm)</option>
                      <option value="F4">F4 / Folio (215 × 330 mm)</option>
                    </select>
                  </div>

                  <div className="inline-flex items-center gap-1.5">
                    <Type className="w-3.5 h-3.5 text-slate-500" />
                    <span className="text-slate-500">Ukuran Huruf:</span>
                    <div className="inline-flex items-center border border-slate-200 rounded bg-white overflow-hidden">
                      <button
                        type="button"
                        onClick={() => handleChangeFontSize(currentFontSize - 0.5)}
                        disabled={currentFontSize <= REPORT_FONT_SIZE_OPTIONS[0]}
                        aria-label="Perkecil ukuran huruf"
                        title="Perkecil ukuran huruf"
                        className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <select
                        value={currentFontSize}
                        onChange={(e) => handleChangeFontSize(Number(e.target.value))}
                        aria-label="Ukuran Huruf Rapor"
                        className="px-2 py-1 text-xs font-medium text-slate-900 bg-white border-x border-slate-200 focus:outline-none focus:bg-slate-50"
                      >
                        {REPORT_FONT_SIZE_OPTIONS.map((size) => (
                          <option key={size} value={size}>
                            {size} pt{size === DEFAULT_REPORT_FONT_SIZE ? ' (Standar)' : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleChangeFontSize(currentFontSize + 0.5)}
                        disabled={
                          currentFontSize >=
                          REPORT_FONT_SIZE_OPTIONS[REPORT_FONT_SIZE_OPTIONS.length - 1]
                        }
                        aria-label="Perbesar ukuran huruf"
                        title="Perbesar ukuran huruf"
                        className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-2">
                    <span className="text-slate-500">Mulai Halaman:</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={startPageNo}
                      onChange={(e) =>
                        setStartPageNo(
                          Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1)))
                        )
                      }
                      className="w-16 px-2 py-1 text-xs font-mono-num border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                {(actionNotice || actionError || printBlockedHint) && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    {actionNotice && (
                      <p className="text-xs font-medium text-emerald-700">{actionNotice}</p>
                    )}
                    {actionError && (
                      <p className="text-xs font-medium text-red-700">{actionError}</p>
                    )}
                    {printBlockedHint && (
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
                        <span>
                          Dialog cetak browser dibatasi oleh jendela pratinjau. Gunakan tombol{' '}
                          <strong>Simpan PDF</strong> untuk mengunduh file PDF vektor siap cetak.
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleSavePdf()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Unduh PDF Vektor
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="print-only-container bg-slate-200/70 p-4 sm:p-8 rounded-lg overflow-x-auto print:overflow-visible space-y-8 print:bg-transparent print:p-0 print:space-y-0">
                {sheetsToRender.map((student) => {
                  const stClass = (student.kelas || school.kelas || '').trim().toLowerCase();
                  const matchedWali = waliKelasAccounts.find(
                    (w) => w.className.trim().toLowerCase() === stClass
                  );
                  const effectiveSchool = matchedWali
                    ? {
                        ...school,
                        waliKelasNama: matchedWali.fullName || school.waliKelasNama,
                        waliKelasNip: matchedWali.nip || school.waliKelasNip,
                      }
                    : school;

                  return (
                    <PrintableFinalReportSheet
                      key={student.id}
                      student={student}
                      school={effectiveSchool}
                      subjects={effectiveSubjects}
                      printOptions={localPrintOptions}
                      startPageNumber={startPageNo}
                    />
                  );
                })}
              </div>
            </div>
          )
        ) : (
          <FinalReportInputView
            students={effectiveStudents}
            subjects={effectiveSubjects}
            school={school}
            selectedClass={selectedClass}
            availableClasses={availableClasses}
            waliKelasAccounts={waliKelasAccounts}
            onSelectClass={setSelectedClass}
            onCreateStudentReport={async (studentData) => {
              const created = await onCreateStudentReport(studentData);
              savePersonalLocalBackup(
                { id: accountId || `irap_${username}`, username, fullName: displayName },
                created,
                effectiveSubjects
              );
              setSyncPacketTick((t) => t + 1);
              setSelectedStudentId(created.id);
              return created;
            }}
            onSaveExistingStudent={async (updated) => {
              await onSaveExistingStudent(updated);
              savePersonalLocalBackup(
                { id: accountId || `irap_${username}`, username, fullName: displayName },
                updated,
                effectiveSubjects
              );
              setSyncPacketTick((t) => t + 1);
              setSelectedStudentId(updated.id);
            }}
            externalTarget={inputExternalTarget}
            printActionLabel="Simpan & Tampilkan Rapor (3 Halaman)"
            onPrintFinalReport={(savedStudentId) => {
              setSelectedStudentId(savedStudentId);
              setPrintScope('single');
              setPortalTab('rapor');
            }}
          />
        )}
      </main>
    </div>
  );
}
