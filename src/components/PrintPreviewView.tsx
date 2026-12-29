import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, ExternalLink, Loader2, Minus, Plus, Printer, Save, Type } from 'lucide-react';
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
import { resolveWaliAccountForClass } from '../utils/semesterFilter';
import { loadKelasXReportMeta } from '../utils/kelasXReportMeta';
import {
  KsSignaturePosition,
  PrintLayoutSettings,
  ShowWaliNameMode,
  SignatureMode,
  applySignatureModeToPrintOptions,
  clampFirstPageNumber,
  clampMarginMm,
  deriveSignatureMode,
  loadPrintLayoutSettings,
  savePrintLayoutSettings,
} from '../utils/printLayoutSettings';
import { printReportDirectly } from '../utils/directPrint';
import { loadKotaTanggalOverride, saveKotaTanggalOverride } from '../utils/kotaTanggal';
import { KotaTanggalEditor } from './KotaTanggalEditor';
import { KepalaSekolahEditor } from './KepalaSekolahEditor';
import { PrintableFinalReportSheet } from './PrintableFinalReportSheet';
import { PrintableKelasXReportSheet } from './PrintableKelasXReportSheet';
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
  onUpdateKotaTanggal?: (nextKotaTanggal: string) => void;
  onUpdateKepalaSekolah?: (next: { nama: string; nip: string }) => void;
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
  onUpdateKotaTanggal,
  onUpdateKepalaSekolah,
}: PrintPreviewViewProps) {
  const [printScope, setPrintScope] = useState<'single' | 'all'>('single');
  const [layoutSettings, setLayoutSettings] = useState<PrintLayoutSettings>(() =>
    loadPrintLayoutSettings()
  );
  const [localKotaTanggal, setLocalKotaTanggal] = useState<string | null>(() =>
    onUpdateKotaTanggal ? null : loadKotaTanggalOverride()
  );
  const effectiveKotaTanggal = localKotaTanggal ?? school.kotaTanggal;

  function handleSaveKotaTanggal(nextKotaTanggal: string) {
    saveKotaTanggalOverride(nextKotaTanggal);
    if (onUpdateKotaTanggal) {
      setLocalKotaTanggal(null);
      onUpdateKotaTanggal(nextKotaTanggal);
    } else {
      setLocalKotaTanggal(nextKotaTanggal);
    }
  }
  const [useKelasXFormat, setUseKelasXFormat] = useState<boolean>(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [printBlockedHint, setPrintBlockedHint] = useState(false);
  const explicitSumatifChoiceRef = useRef<boolean>(false);
  const printContainerRef = useRef<HTMLDivElement>(null);

  const updateLayoutSettings = (patch: Partial<PrintLayoutSettings>) => {
    setLayoutSettings((prev) => {
      const next: PrintLayoutSettings = { ...prev, ...patch };
      savePrintLayoutSettings(next);
      return next;
    });
  };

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
  const signatureMode = deriveSignatureMode(printOptions);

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
    if (useKelasXFormat || rawReportFormat === 'rapor_akhir' || explicitSumatifChoiceRef.current) {
      return false;
    }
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
  }, [useKelasXFormat, rawReportFormat, printScope, rawSelectedStudent, rawClassStudents]);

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
    () =>
      !useKelasXFormat && reportFormat === 'rapor_akhir'
        ? resolveRaporAkhirSubjects(subjects)
        : subjects,
    [useKelasXFormat, reportFormat, subjects]
  );

  const effectiveStudents = useMemo(
    () =>
      !useKelasXFormat && reportFormat === 'rapor_akhir'
        ? students.map((s) =>
            normalizeStudentEnrollmentForRapor(s, subjects, effectiveSubjects)
          )
        : students,
    [useKelasXFormat, reportFormat, students, subjects, effectiveSubjects]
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

  const activeFormatKey: 'sumatif' | 'rapor_akhir' | 'kelas_x' = useKelasXFormat
    ? 'kelas_x'
    : reportFormat;

  function buildExportFilename(): string {
    const prefix = useKelasXFormat
      ? 'Rapor_Kelas_X'
      : reportFormat === 'rapor_akhir'
        ? 'Rapor'
        : 'Laporan_Sumatif';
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

  function handleGenerateClassReports() {
    setActionError(null);
    setPrintBlockedHint(false);
    if (classStudents.length === 0) {
      setActionError('Tidak ada siswa pada kelas yang dipilih.');
      return;
    }
    setPrintScope('all');
    const classLabel = selectedClass === 'ALL' ? 'Semua Kelas' : `Kelas ${selectedClass}`;
    setActionNotice(
      `Rapor ${classLabel} berhasil digenerate (${classStudents.length} siswa · ${printOptions.paperSize}, mulai halaman ${layoutSettings.firstPageNumber}). Siap dicetak.`
    );
  }

  function handlePrint() {
    if (sheetsToRender.length === 0) {
      setActionError('Tidak ada data siswa yang siap dicetak.');
      return;
    }

    setActionError(null);
    setActionNotice(null);
    setPrintBlockedHint(false);

    printReportDirectly({
      title: buildExportFilename().replace(/\.pdf$/i, ''),
      container: printContainerRef.current,
      paperSize: printOptions.paperSize,
      marginsMm: {
        top: layoutSettings.marginTopMm,
        right: layoutSettings.marginRightMm,
        bottom: layoutSettings.marginBottomMm,
        left: layoutSettings.marginLeftMm,
      },
      onStarted: () => {
        setPrintBlockedHint(false);
      },
      onBlocked: () => {
        setPrintBlockedHint(true);
      },
    });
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
      const fileName = buildExportFilename();
      let totalPages = 0;

      if (useKelasXFormat) {
        const { exportKelasXVectorPdf } = await import('../utils/vectorPdfExport');
        totalPages = exportKelasXVectorPdf({
          students: sheetsToRender,
          school: { ...school, kotaTanggal: effectiveKotaTanggal },
          subjects: effectiveSubjects,
          paperSize: printOptions.paperSize,
          fontSize: currentFontSize,
          showQrSignatures: printOptions.showQrSignatures,
          showParentSignLine: printOptions.showParentSignLine,
          waliKelasAccounts,
          startPageNumber: layoutSettings.firstPageNumber,
          fileName,
          layoutSettings,
        });
      } else {
        const { exportVectorReportPdf } = await import('../utils/vectorPdfExport');
        totalPages = exportVectorReportPdf({
          students: sheetsToRender,
          school: { ...school, kotaTanggal: effectiveKotaTanggal },
          subjects: effectiveSubjects,
          printOptions: { ...printOptions, reportFormat },
          waliKelasAccounts,
          startPageNumber: layoutSettings.firstPageNumber,
          fileName,
          layoutSettings,
        });
      }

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
      <div className="bg-white border border-slate-200 rounded-md p-10 text-center">
        <p className="text-sm font-medium text-slate-700">
          Tidak ada data siswa untuk dicetak.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Tambahkan siswa terlebih dahulu pada menu Daftar &amp; Rekap Siswa.
        </p>
      </div>
    );
  }

  const labelClass = 'block text-xs font-semibold text-slate-700 mb-1.5';
  const fieldClass =
    'w-full px-3 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#58728f] focus:ring-1 focus:ring-[#58728f]/20 transition-colors';

  return (
    <div className="space-y-4 print:space-y-0">
      {/* Dynamic paper size and user-configured margins applied identically to screen preview & print */}
      <style>{`
        .print-preview-desk .report-sheet {
          width: ${printOptions.paperSize === 'F4' ? '215mm' : '210mm'} !important;
          min-height: ${printOptions.paperSize === 'F4' ? '330mm' : '297mm'} !important;
          padding-top: ${layoutSettings.marginTopMm}mm !important;
          padding-right: ${layoutSettings.marginRightMm}mm !important;
          padding-bottom: ${layoutSettings.marginBottomMm}mm !important;
          padding-left: ${layoutSettings.marginLeftMm}mm !important;
        }
        @media print {
          @page {
            size: ${printOptions.paperSize === 'F4' ? '215mm 330mm' : '210mm 297mm'};
            margin: 0;
          }
          .print-preview-desk .report-sheet {
            width: ${printOptions.paperSize === 'F4' ? '215mm' : '210mm'} !important;
            min-height: ${printOptions.paperSize === 'F4' ? '330mm' : '297mm'} !important;
            padding-top: ${layoutSettings.marginTopMm}mm !important;
            padding-right: ${layoutSettings.marginRightMm}mm !important;
            padding-bottom: ${layoutSettings.marginBottomMm}mm !important;
            padding-left: ${layoutSettings.marginLeftMm}mm !important;
          }
        }
      `}</style>

      {/* Card 1: CETAK NILAI RAPOR SISWA + Pengaturan Hasil Cetak */}
      <div className="no-print bg-white border border-slate-200 rounded-md shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold tracking-wide text-slate-700 uppercase">
            Cetak Nilai Rapor Siswa
          </h2>
        </div>

        <div className="px-5 py-4 space-y-5">
          <div>
            <h3 className="text-[13px] font-semibold text-slate-700 mb-3.5">
              Pengaturan Hasil Cetak
            </h3>

            {/* Baris 1: 6 kolom pengaturan kertas, margin, halaman */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div>
                <label htmlFor="print-paper-size" className={labelClass}>
                  Ukuran Kertas:
                </label>
                <select
                  id="print-paper-size"
                  value={printOptions.paperSize}
                  onChange={(e) =>
                    onUpdatePrintOptions({
                      ...printOptions,
                      paperSize: e.target.value as 'A4' | 'F4',
                    })
                  }
                  className={fieldClass}
                >
                  <option value="A4">A4</option>
                  <option value="F4">F4 / Folio</option>
                </select>
              </div>

              <div>
                <label htmlFor="print-margin-left" className={labelClass}>
                  Margin Kiri (mm):
                </label>
                <input
                  id="print-margin-left"
                  type="number"
                  min={5}
                  max={45}
                  value={layoutSettings.marginLeftMm}
                  onChange={(e) =>
                    updateLayoutSettings({
                      marginLeftMm: clampMarginMm(Number(e.target.value), 20),
                    })
                  }
                  className={`${fieldClass} text-center tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="print-margin-right" className={labelClass}>
                  Margin Kanan (mm):
                </label>
                <input
                  id="print-margin-right"
                  type="number"
                  min={5}
                  max={45}
                  value={layoutSettings.marginRightMm}
                  onChange={(e) =>
                    updateLayoutSettings({
                      marginRightMm: clampMarginMm(Number(e.target.value), 20),
                    })
                  }
                  className={`${fieldClass} text-center tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="print-margin-top" className={labelClass}>
                  Margin Atas (mm):
                </label>
                <input
                  id="print-margin-top"
                  type="number"
                  min={5}
                  max={45}
                  value={layoutSettings.marginTopMm}
                  onChange={(e) =>
                    updateLayoutSettings({
                      marginTopMm: clampMarginMm(Number(e.target.value), 20),
                    })
                  }
                  className={`${fieldClass} text-center tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="print-margin-bottom" className={labelClass}>
                  Margin Bawah (mm):
                </label>
                <input
                  id="print-margin-bottom"
                  type="number"
                  min={5}
                  max={45}
                  value={layoutSettings.marginBottomMm}
                  onChange={(e) =>
                    updateLayoutSettings({
                      marginBottomMm: clampMarginMm(Number(e.target.value), 10),
                    })
                  }
                  className={`${fieldClass} text-center tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="print-first-page" className={labelClass}>
                  Halaman Pertama:
                </label>
                <input
                  id="print-first-page"
                  type="number"
                  min={1}
                  max={99}
                  value={layoutSettings.firstPageNumber}
                  onChange={(e) =>
                    updateLayoutSettings({
                      firstPageNumber: clampFirstPageNumber(Number(e.target.value)),
                    })
                  }
                  className={`${fieldClass} text-center tabular-nums`}
                />
              </div>
            </div>

            {/* Baris 2: 4 kolom tanda tangan & pilih kelas */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="print-signature-mode" className={labelClass}>
                  Isi Tanda Tangan:
                </label>
                <select
                  id="print-signature-mode"
                  value={signatureMode}
                  onChange={(e) =>
                    onUpdatePrintOptions(
                      applySignatureModeToPrintOptions(
                        e.target.value as SignatureMode,
                        printOptions
                      )
                    )
                  }
                  className={fieldClass}
                >
                  <option value="none">Tanpa Tanda Tangan</option>
                  <option value="qr">Dengan QR Code</option>
                  <option value="parent_line">Garis Tanda Tangan Orang Tua</option>
                  <option value="both">QR Code + Garis Orang Tua</option>
                </select>
              </div>

              <div>
                <label htmlFor="print-ks-position" className={labelClass}>
                  Posisi Tanda Tangan KS:
                </label>
                <select
                  id="print-ks-position"
                  value={layoutSettings.ksSignaturePosition}
                  onChange={(e) =>
                    updateLayoutSettings({
                      ksSignaturePosition: e.target.value as KsSignaturePosition,
                    })
                  }
                  className={fieldClass}
                >
                  <option value="below_wali">Dibawah Wali Kelas</option>
                  <option value="center">Ditengah (Bawah)</option>
                  <option value="below_parent">Dibawah Orang Tua</option>
                </select>
              </div>

              <div>
                <label htmlFor="print-wali-name" className={labelClass}>
                  Tampil Nama Wali:
                </label>
                <select
                  id="print-wali-name"
                  value={layoutSettings.showWaliName}
                  onChange={(e) =>
                    updateLayoutSettings({
                      showWaliName: e.target.value as ShowWaliNameMode,
                    })
                  }
                  className={fieldClass}
                >
                  <option value="show">Isi Nama Wali Kelas</option>
                  <option value="hide">Kosongkan Nama Wali Kelas</option>
                </select>
              </div>

              <div>
                <label htmlFor="print-select-class" className={labelClass}>
                  Pilih Kelas :
                </label>
                <select
                  id="print-select-class"
                  value={selectedClass}
                  onChange={(e) => onSelectClass(e.target.value)}
                  className={fieldClass}
                >
                  <option value="ALL">Semua Kelas ({students.length})</option>
                  {availableClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Opsi tambahan ringkas (format rapor, pilihan siswa, ukuran huruf) */}
          <div className="pt-4 border-t border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPrintScope('single')}
                  className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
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
                  className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                    printScope === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua Siswa ({classStudents.length})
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
                    aria-label="Pilih Siswa"
                    className="px-3 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#58728f] min-w-[210px]"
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
                      Akun Personal: @
                      {selectedStudent.lastInputByUsername ||
                        personalEntryByStudentId.get(selectedStudent.id)?.accountUsername}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setUseKelasXFormat(false);
                    explicitSumatifChoiceRef.current = true;
                    onUpdatePrintOptions({ ...printOptions, reportFormat: 'sumatif' });
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                    activeFormatKey === 'sumatif'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sumatif
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUseKelasXFormat(false);
                    explicitSumatifChoiceRef.current = false;
                    onUpdatePrintOptions({ ...printOptions, reportFormat: 'rapor_akhir' });
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                    activeFormatKey === 'rapor_akhir'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Rapor Nilai Jadi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUseKelasXFormat(true);
                    explicitSumatifChoiceRef.current = false;
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                    activeFormatKey === 'kelas_x'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Format Kelas X (2 Hal)
                </button>
              </div>

              <div className="inline-flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 text-slate-500" />
                <div className="inline-flex items-center border border-slate-300 rounded bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => handleChangeFontSize(currentFontSize - 0.5)}
                    disabled={currentFontSize <= REPORT_FONT_SIZE_OPTIONS[0]}
                    aria-label="Perkecil ukuran huruf"
                    className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <select
                    value={currentFontSize}
                    onChange={(e) => handleChangeFontSize(Number(e.target.value))}
                    aria-label="Ukuran Huruf Rapor"
                    className="px-2 py-1 text-xs font-medium text-slate-800 bg-white border-x border-slate-200 focus:outline-none"
                  >
                    {REPORT_FONT_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size} pt{size === DEFAULT_REPORT_FONT_SIZE ? ' (Std)' : ''}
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
                    className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>

            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-2">
            <KotaTanggalEditor
              value={effectiveKotaTanggal}
              onSave={handleSaveKotaTanggal}
            />
            {onUpdateKepalaSekolah && (
              <KepalaSekolahEditor
                nama={school.kepalaSekolahNama}
                nip={school.kepalaSekolahNip}
                onSave={onUpdateKepalaSekolah}
              />
            )}
          </div>
        </div>
      </div>

      {/* Card 2: Bar Aksi Generate & Cetak Langsung Rapor */}
      <div className="no-print bg-white border border-slate-200 rounded-md shadow-xs px-5 py-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSavePdf()}
              disabled={exportingPdf || sheetsToRender.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {exportingPdf ? 'Menyiapkan PDF...' : 'Unduh PDF'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={handleGenerateClassReports}
              disabled={exportingPdf || classStudents.length === 0}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#6b86a3] hover:bg-[#58728f] rounded transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Generate Rapor Kelas ini
            </button>

            <span className="hidden sm:inline-block h-5 w-px bg-slate-300" aria-hidden="true" />

            <button
              type="button"
              onClick={handlePrint}
              disabled={exportingPdf || sheetsToRender.length === 0}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#6b86a3] hover:bg-[#58728f] rounded transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              {exportingPdf ? 'Menyiapkan Cetak...' : 'Cetak Langsung Rapor'}
            </button>
          </div>
        </div>

        {(actionNotice || actionError || printBlockedHint) && (
          <div className="pt-2 border-t border-slate-100 space-y-2">
            {actionNotice && (
              <p className="text-xs font-medium text-emerald-700">{actionNotice}</p>
            )}
            {actionError && <p className="text-xs font-medium text-red-700">{actionError}</p>}
            {printBlockedHint && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                <span>
                  Jendela pratinjau ini membatasi dialog cetak langsung. Klik{' '}
                  <strong>Buka di Tab Baru</strong> untuk langsung mencetak ke printer tanpa
                  menyimpan PDF, atau tekan <strong>Ctrl + P / Cmd + P</strong>.
                </span>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6b86a3] rounded hover:bg-[#58728f] whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka di Tab Baru
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Printable Preview Desk */}
      <div
        ref={printContainerRef}
        className="print-only-container print-preview-desk bg-slate-200/70 p-4 sm:p-8 rounded-md overflow-x-auto print:overflow-visible space-y-8 print:bg-transparent print:p-0 print:space-y-0"
      >
        {sheetsToRender.map((student) => {
          const stClass = (student.kelas || school.kelas || '').trim();
          const matchedWali = resolveWaliAccountForClass(
            waliKelasAccounts,
            stClass,
            student.tahunPelajaran || school.tahunPelajaran
          );
          const effectiveSchool = matchedWali
            ? {
                ...school,
                kotaTanggal: effectiveKotaTanggal,
                waliKelasNama: matchedWali.fullName || school.waliKelasNama,
                waliKelasNip: matchedWali.nip || school.waliKelasNip,
              }
            : { ...school, kotaTanggal: effectiveKotaTanggal };

          const showWaliName = layoutSettings.showWaliName === 'show';

          if (useKelasXFormat) {
            const kelasXMeta = loadKelasXReportMeta(student.id, student.kelas || school.kelas);
            return (
              <PrintableKelasXReportSheet
                key={student.id}
                student={student}
                school={effectiveSchool}
                subjects={effectiveSubjects}
                paperSize={printOptions.paperSize}
                fontSize={currentFontSize}
                showQrSignatures={printOptions.showQrSignatures}
                showParentSignLine={printOptions.showParentSignLine}
                startPageNumber={layoutSettings.firstPageNumber}
                kenaikanKelas={kelasXMeta?.kenaikanKelas}
                ekskulPredicates={kelasXMeta?.ekskulPredicates}
                ksSignaturePosition={layoutSettings.ksSignaturePosition}
                showWaliName={showWaliName}
              />
            );
          }

          return reportFormat === 'rapor_akhir' ? (
            <div key={student.id} className="report-student-bundle space-y-8 print:space-y-0">
              <PrintableFinalReportSheet
                student={student}
                school={effectiveSchool}
                subjects={effectiveSubjects}
                printOptions={{ ...printOptions, reportFormat }}
                startPageNumber={layoutSettings.firstPageNumber}
                ksSignaturePosition={layoutSettings.ksSignaturePosition}
                showWaliName={showWaliName}
              />
            </div>
          ) : (
            <div key={student.id} className="report-student-bundle space-y-8 print:space-y-0">
              <PrintableReportSheet
                student={student}
                school={effectiveSchool}
                subjects={effectiveSubjects}
                printOptions={{ ...printOptions, reportFormat }}
                pageNumber={layoutSettings.firstPageNumber}
                ksSignaturePosition={layoutSettings.ksSignaturePosition}
                showWaliName={showWaliName}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
