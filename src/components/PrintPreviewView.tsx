import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Minus, Plus, Printer, Type } from 'lucide-react';
import {
  DEFAULT_REPORT_FONT_SIZE,
  REPORT_FONT_SIZE_OPTIONS,
  normalizeReportFontSize,
  normalizeStudentEnrollmentForRapor,
  resolveRaporAkhirSubjects,
} from '../constants/defaultData';
import {
  InputRaporEntry,
  PrintOptions,
  ReportFormat,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';
import { PrintableFinalReportSheet } from './PrintableFinalReportSheet';
import { PrintableReportSheet } from './PrintableReportSheet';

function hasFinalReportInputsOnly(st: Student): boolean {
  const hasFinal =
    Boolean(st.lastInputByAccountId) ||
    Object.values(st.finalScores ?? {}).some((v) => typeof v === 'number' && Number.isFinite(v)) ||
    Object.values(st.competencyNotes ?? {}).some(
      (v) => typeof v === 'string' && v.trim().length > 0
    );
  const hasSumatif = Object.values(st.scores ?? {}).some(
    (arr) => Array.isArray(arr) && arr.length > 0
  );
  return hasFinal && !hasSumatif;
}

interface PrintPreviewViewProps {
  students: Student[];
  selectedStudentId: string;
  school: SchoolConfig;
  subjects: Subject[];
  printOptions: PrintOptions;
  selectedClass: string;
  availableClasses: string[];
  waliKelasAccounts?: WaliKelasAccount[];
  inputRaporEntries?: InputRaporEntry[];
  onSelectClass: (className: string) => void;
  onSelectStudent: (studentId: string) => void;
  onUpdatePrintOptions: (updated: PrintOptions) => void;
}

function sanitizeFileSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

export function PrintPreviewView({
  students,
  selectedStudentId,
  school,
  subjects,
  printOptions,
  selectedClass,
  availableClasses,
  waliKelasAccounts = [],
  inputRaporEntries = [],
  onSelectClass,
  onSelectStudent,
  onUpdatePrintOptions,
}: PrintPreviewViewProps) {
  const [printScope, setPrintScope] = useState<'single' | 'all'>('single');
  const [startPageNo, setStartPageNo] = useState<number>(1);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [printBlockedHint, setPrintBlockedHint] = useState(false);
  const explicitSumatifChoiceRef = useRef<boolean>(false);

  const personalEntryByStudentId = useMemo(() => {
    const map = new Map<string, InputRaporEntry>();
    for (const entry of inputRaporEntries) {
      const prev = map.get(entry.studentId);
      if (!prev || (entry.updatedAt ?? '') >= (prev.updatedAt ?? '')) {
        map.set(entry.studentId, entry);
      }
    }
    return map;
  }, [inputRaporEntries]);

  const rawReportFormat: ReportFormat =
    printOptions.reportFormat === 'rapor_akhir' ? 'rapor_akhir' : 'sumatif';
  const currentFontSize = normalizeReportFontSize(printOptions.fontSize);

  function handleChangeFontSize(nextSize: number) {
    onUpdatePrintOptions({
      ...printOptions,
      fontSize: normalizeReportFontSize(nextSize),
    });
  }

  const targetClassKey = selectedClass.trim().toLowerCase();
  const rawClassStudents =
    selectedClass === 'ALL'
      ? students
      : students.filter((s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetClassKey);

  const rawSelectedStudent =
    rawClassStudents.find((s) => s.id === selectedStudentId) ?? rawClassStudents[0];

  const shouldAutoRaporAkhir = useMemo(() => {
    if (rawReportFormat === 'rapor_akhir' || explicitSumatifChoiceRef.current) return false;
    if (printScope === 'single' && rawSelectedStudent) {
      return hasFinalReportInputsOnly(rawSelectedStudent);
    }
    return (
      rawClassStudents.length > 0 &&
      rawClassStudents.some((s) => hasFinalReportInputsOnly(s)) &&
      !rawClassStudents.some((s) =>
        Object.values(s.scores ?? {}).some((arr) => Array.isArray(arr) && arr.length > 0)
      )
    );
  }, [rawReportFormat, printScope, rawSelectedStudent, rawClassStudents]);

  const reportFormat: ReportFormat = shouldAutoRaporAkhir ? 'rapor_akhir' : rawReportFormat;

  useEffect(() => {
    if (shouldAutoRaporAkhir) {
      onUpdatePrintOptions({
        ...printOptions,
        reportFormat: 'rapor_akhir',
      });
    }
  }, [shouldAutoRaporAkhir]);

  const effectiveSubjects = useMemo(
    () => (reportFormat === 'rapor_akhir' ? resolveRaporAkhirSubjects(subjects) : subjects),
    [reportFormat, subjects]
  );

  const effectiveStudents = useMemo(
    () =>
      reportFormat === 'rapor_akhir'
        ? students.map((s) =>
            normalizeStudentEnrollmentForRapor(s, subjects, effectiveSubjects)
          )
        : students,
    [reportFormat, students, subjects, effectiveSubjects]
  );

  const classStudents =
    selectedClass === 'ALL'
      ? effectiveStudents
      : effectiveStudents.filter(
          (s) => (s.kelas || school.kelas || '').trim().toLowerCase() === targetClassKey
        );

  const selectedStudent =
    classStudents.find((s) => s.id === selectedStudentId) ?? classStudents[0];
  const sheetsToRender =
    printScope === 'all' ? classStudents : selectedStudent ? [selectedStudent] : [];

  function buildExportFilename(): string {
    const prefix = reportFormat === 'rapor_akhir' ? 'Rapor' : 'Laporan_Sumatif';
    if (printScope === 'single' && selectedStudent) {
      return `${prefix}_${sanitizeFileSegment(selectedStudent.name, 'Siswa')}_${sanitizeFileSegment(
        selectedStudent.kelas || school.kelas,
        'Kelas'
      )}.pdf`;
    }
    const scopeLabel =
      selectedClass === 'ALL'
        ? 'Semua_Kelas'
        : `Kelas_${sanitizeFileSegment(selectedClass, 'Semua')}`;
    return `${prefix}_${scopeLabel}.pdf`;
  }

  function handlePrint() {
    setActionError(null);
    setActionNotice(null);
    setPrintBlockedHint(false);

    const prevTitle = document.title;
    const printTitle = buildExportFilename().replace(/\.pdf$/i, '');
    document.title = printTitle;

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
        printOptions: { ...printOptions, reportFormat },
        waliKelasAccounts,
        startPageNumber: startPageNo,
        fileName,
      });
      setActionNotice(
        `File PDF vektor "${fileName}" (${totalPages} halaman ${printOptions.paperSize}) berhasil diunduh.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? `Gagal membuat file PDF: ${err.message}` : 'Gagal membuat file PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  if (students.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
        <p className="text-sm font-medium text-slate-700">
          Tidak ada data siswa untuk dicetak.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Tambahkan siswa terlebih dahulu pada menu Daftar &amp; Rekap Siswa.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Dynamic @page paper size matching user selection */}
      <style media="print">{`
        @page {
          size: ${printOptions.paperSize === 'F4' ? '215mm 330mm' : 'A4 portrait'};
        }
        .report-sheet {
          min-height: ${printOptions.paperSize === 'F4' ? '306mm' : '274mm'};
        }
      `}</style>

      {/* Print Controls Toolbar (Hidden when printing) */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedClass}
              onChange={(e) => onSelectClass(e.target.value)}
              aria-label="Filter Kelas Cetak"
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
                  ? `Semua Siswa (${classStudents.length} Lembar)`
                  : `Semua Siswa ${selectedClass} (${classStudents.length} Lembar)`}
              </button>
            </div>

            {printScope === 'single' && selectedStudent && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedStudent.id}
                  onChange={(e) => {
                    explicitSumatifChoiceRef.current = false;
                    onSelectStudent(e.target.value);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[230px]"
                >
                  {classStudents.map((s) => {
                    const hasPersonal =
                      personalEntryByStudentId.has(s.id) || Boolean(s.lastInputByUsername);
                    return (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.kelas} · {s.nis}){hasPersonal ? ' • Personal' : ''}
                      </option>
                    );
                  })}
                </select>
                {(selectedStudent.lastInputByUsername ||
                  personalEntryByStudentId.get(selectedStudent.id)?.accountUsername) && (
                  <span className="text-[11px] font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded px-2 py-1">
                    Inputan Akun Personal: @
                    {selectedStudent.lastInputByUsername ||
                      personalEntryByStudentId.get(selectedStudent.id)?.accountUsername}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => {
                  explicitSumatifChoiceRef.current = true;
                  onUpdatePrintOptions({ ...printOptions, reportFormat: 'sumatif' });
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  reportFormat === 'sumatif'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Laporan Sumatif
              </button>
              <button
                type="button"
                onClick={() => {
                  explicitSumatifChoiceRef.current = false;
                  onUpdatePrintOptions({ ...printOptions, reportFormat: 'rapor_akhir' });
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  reportFormat === 'rapor_akhir'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Rapor Nilai Jadi
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              disabled={exportingPdf || sheetsToRender.length === 0}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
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

        {/* Fine-tune options */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={printOptions.showOverallAverageRow}
              onChange={(e) =>
                onUpdatePrintOptions({
                  ...printOptions,
                  showOverallAverageRow: e.target.checked,
                })
              }
              className="accent-blue-800 rounded"
            />
            Tampilkan baris Rata-rata Akhir Siswa di tabel rapor
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={printOptions.showQrSignatures}
              onChange={(e) =>
                onUpdatePrintOptions({
                  ...printOptions,
                  showQrSignatures: e.target.checked,
                })
              }
              className="accent-blue-800 rounded"
            />
            Tampilkan QR Code tanda tangan
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={printOptions.showParentSignLine}
              onChange={(e) =>
                onUpdatePrintOptions({
                  ...printOptions,
                  showParentSignLine: e.target.checked,
                })
              }
              className="accent-blue-800 rounded"
            />
            Garis tanda tangan Orang Tua/Wali
          </label>

          <div className="inline-flex items-center gap-2">
            <span className="text-slate-500">Ukuran Kertas:</span>
            <select
              value={printOptions.paperSize}
              onChange={(e) =>
                onUpdatePrintOptions({
                  ...printOptions,
                  paperSize: e.target.value as 'A4' | 'F4',
                })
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
                  currentFontSize >= REPORT_FONT_SIZE_OPTIONS[REPORT_FONT_SIZE_OPTIONS.length - 1]
                }
                aria-label="Perbesar ukuran huruf"
                title="Perbesar ukuran huruf"
                className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition-colors"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          </div>

          {reportFormat === 'rapor_akhir' && (
            <div className="inline-flex items-center gap-2">
              <span className="text-slate-500">Mulai Halaman:</span>
              <input
                type="number"
                min={1}
                max={20}
                value={startPageNo}
                onChange={(e) =>
                  setStartPageNo(Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1))))
                }
                className="w-16 px-2 py-1 text-xs font-mono-num border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-700"
              />
            </div>
          )}
        </div>

        {(actionNotice || actionError || printBlockedHint) && (
          <div className="pt-2 border-t border-slate-100 space-y-2">
            {actionNotice && (
              <p className="text-xs font-medium text-emerald-700">{actionNotice}</p>
            )}
            {actionError && <p className="text-xs font-medium text-red-700">{actionError}</p>}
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

      {/* Printable Preview Desk */}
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

          return reportFormat === 'rapor_akhir' ? (
            <PrintableFinalReportSheet
              key={student.id}
              student={student}
              school={effectiveSchool}
              subjects={effectiveSubjects}
              printOptions={{ ...printOptions, reportFormat }}
              startPageNumber={startPageNo}
            />
          ) : (
            <PrintableReportSheet
              key={student.id}
              student={student}
              school={effectiveSchool}
              subjects={effectiveSubjects}
              printOptions={{ ...printOptions, reportFormat }}
              pageNumber={1}
            />
          );
        })}
      </div>
    </div>
  );
}
