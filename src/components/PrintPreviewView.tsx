import { useState } from 'react';
import { Printer } from 'lucide-react';
import { PrintOptions, SchoolConfig, Student, Subject, WaliKelasAccount } from '../types/sas';
import { PrintableReportSheet } from './PrintableReportSheet';

interface PrintPreviewViewProps {
  students: Student[];
  selectedStudentId: string;
  school: SchoolConfig;
  subjects: Subject[];
  printOptions: PrintOptions;
  selectedClass: string;
  availableClasses: string[];
  waliKelasAccounts?: WaliKelasAccount[];
  onSelectClass: (className: string) => void;
  onSelectStudent: (studentId: string) => void;
  onUpdatePrintOptions: (updated: PrintOptions) => void;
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
  onSelectClass,
  onSelectStudent,
  onUpdatePrintOptions,
}: PrintPreviewViewProps) {
  const [printScope, setPrintScope] = useState<'single' | 'all'>('single');

  const classStudents =
    selectedClass === 'ALL'
      ? students
      : students.filter((s) => (s.kelas || school.kelas || '').trim() === selectedClass);

  const selectedStudent =
    classStudents.find((s) => s.id === selectedStudentId) ?? classStudents[0];
  const sheetsToRender =
    printScope === 'all' ? classStudents : selectedStudent ? [selectedStudent] : [];

  function handlePrint() {
    window.print();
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
    <div className="space-y-6">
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
              <select
                value={selectedStudent.id}
                onChange={(e) => onSelectStudent(e.target.value)}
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

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            Cetak / Simpan PDF
          </button>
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
        </div>
      </div>

      {/* Printable Preview Desk */}
      <div className="print-only-container bg-slate-200/70 p-4 sm:p-8 rounded-lg overflow-x-auto space-y-8 print:bg-transparent print:p-0 print:space-y-0">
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
            <PrintableReportSheet
              key={student.id}
              student={student}
              school={effectiveSchool}
              subjects={subjects}
              printOptions={printOptions}
              pageNumber={1}
            />
          );
        })}
      </div>
    </div>
  );
}
