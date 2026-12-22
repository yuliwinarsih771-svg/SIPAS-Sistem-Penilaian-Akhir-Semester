import { PrintOptions, SchoolConfig, Student, Subject } from '../types/sas';
import { getReportFontSizeClass } from '../constants/defaultData';
import {
  calculateStudentOverallWithKkm,
  calculateSubjectAverage,
  formatScore,
  formatSumatifDetails,
  groupSubjects,
} from '../utils/calculations';
import { KsSignaturePosition } from '../utils/printLayoutSettings';
import { QrCodeSvg } from './QrCodeSvg';

interface PrintableReportSheetProps {
  student: Student;
  school: SchoolConfig;
  subjects: Subject[];
  printOptions: PrintOptions;
  pageNumber?: number;
  ksSignaturePosition?: KsSignaturePosition;
  showWaliName?: boolean;
}

export function PrintableReportSheet({
  student,
  school,
  subjects,
  printOptions,
  pageNumber = 1,
  ksSignaturePosition = 'center',
  showWaliName = true,
}: PrintableReportSheetProps) {
  const grouped = groupSubjects(subjects);
  const overall = calculateStudentOverallWithKkm(student, subjects, school.kkmDefault);

  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSchoolName = student.namaSekolah || school.namaSekolah || '-';
  const effectiveAddress = student.alamatSekolah || school.alamatSekolah || '-';
  const effectiveFase = student.fase || school.fase || '-';
  const effectiveSemester = student.semester || school.semester || '-';
  const effectiveTahun = student.tahunPelajaran || school.tahunPelajaran || '-';

  const waliQrPayload = `Wali Kelas: ${school.waliKelasNama} | NIP: ${school.waliKelasNip} | Siswa: ${student.name} (${student.nis}) | Kelas: ${effectiveKelas} | Rerata: ${formatScore(overall.average)}`;
  const kepsekQrPayload = `Kepala Sekolah: ${school.kepalaSekolahNama} | NIP: ${school.kepalaSekolahNip} | Sekolah: ${effectiveSchoolName} | Siswa: ${student.name} (${student.nis})`;

  // Running row counter across groups
  let runningNo = 0;

  const fontClass = getReportFontSizeClass(printOptions.fontSize);

  return (
    <article
      className={`report-sheet mx-auto bg-white text-[#111827] flex flex-col justify-between shadow-sm border border-slate-300 print:border-0 print:shadow-none ${
        printOptions.paperSize === 'F4'
          ? 'w-[215mm] min-h-[330mm] px-[14mm] py-[11mm]'
          : 'w-[210mm] min-h-[297mm] px-[14mm] py-[11mm]'
      } ${fontClass}`}
    >
      <div>
        {/* Header Identity Block */}
        <div className="grid grid-cols-[1.55fr_1fr] gap-6 text-[1.05em] leading-[1.48] text-[#1f2937]">
          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <td className="w-[104px] align-top py-[1px]">Nama</td>
                <td className="w-[12px] align-top py-[1px]">:</td>
                <td className="align-top py-[1px] font-normal uppercase">{student.name || '-'}</td>
              </tr>
              <tr>
                <td className="align-top py-[1px]">NIS/NISN</td>
                <td className="align-top py-[1px]">:</td>
                <td className="align-top py-[1px]">
                  {student.nis || '-'} / {student.nisn || '-'}
                </td>
              </tr>
              <tr>
                <td className="align-top py-[1px]">Nama Sekolah</td>
                <td className="align-top py-[1px]">:</td>
                <td className="align-top py-[1px] uppercase">{effectiveSchoolName}</td>
              </tr>
              <tr>
                <td className="align-top py-[1px]">Alamat</td>
                <td className="align-top py-[1px]">:</td>
                <td className="align-top py-[1px] uppercase">{effectiveAddress}</td>
              </tr>
            </tbody>
          </table>

          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <td className="w-[102px] align-top py-[1px]">Kelas</td>
                <td className="w-[12px] align-top py-[1px]">:</td>
                <td className="align-top py-[1px]">{effectiveKelas}</td>
              </tr>
              <tr>
                <td className="align-top py-[1px]">Fase</td>
                <td className="align-top py-[1px]">:</td>
                <td className="align-top py-[1px]">{effectiveFase}</td>
              </tr>
              <tr>
                <td className="align-top py-[1px]">Semester</td>
                <td className="align-top py-[1px]">:</td>
                <td className="align-top py-[1px]">{effectiveSemester}</td>
              </tr>
              <tr>
                <td className="align-top py-[1px]">Tahun Pelajaran</td>
                <td className="align-top py-[1px]">:</td>
                <td className="align-top py-[1px]">{effectiveTahun}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Document Title */}
        <h2 className="text-center font-bold text-[1.24em] tracking-[0.015em] text-[#111827] mt-4 mb-3 uppercase">
          LAPORAN HASIL PENILAIAN SUMATIF SISWA
        </h2>

        {/* Main Sumatif Table */}
        <table className="w-full border-collapse border border-[#374151] text-[1em] leading-[1.28]">
          <thead>
            <tr className="bg-white font-bold text-[#111827]">
              <th className="border border-[#374151] py-[6px] px-1.5 text-center w-[32px]">No</th>
              <th className="border border-[#374151] py-[6px] px-2 text-center w-[195px]">
                Mata Pelajaran
              </th>
              <th className="border border-[#374151] py-[6px] px-2 text-center w-[84px]">
                Rerata Nilai
              </th>
              <th className="border border-[#374151] py-[6px] px-2 text-center">
                Rincian Nilai Sumatif
              </th>
            </tr>
          </thead>
          <tbody>
            {grouped.map((grp) => (
              <FragmentGroup
                key={grp.group}
                groupTitle={grp.group}
                items={grp.items}
                student={student}
                getNextNo={() => {
                  runningNo += 1;
                  return runningNo;
                }}
              />
            ))}

            {printOptions.showOverallAverageRow && (
              <tr className="bg-slate-50/70 font-bold">
                <td
                  colSpan={2}
                  className="border border-[#374151] py-[5px] px-2 text-left text-[#111827]"
                >
                  Rata-rata Nilai Akhir Siswa
                </td>
                <td className="border border-[#374151] py-[5px] px-2 text-center tabular-nums text-[#111827]">
                  {formatScore(overall.average)}
                </td>
                <td className="border border-[#374151] py-[5px] px-2 text-left text-[#1f2937] font-normal">
                  Rata-rata dari {overall.completedCount} mata pelajaran (Total poin:{' '}
                  {overall.totalPoints.toFixed(2)})
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {/* Attendance Table */}
        <table className="w-[46%] border-collapse border border-[#374151] text-[1em] mt-4">
          <tbody>
            <tr>
              <td className="border border-[#374151] py-[4px] px-2 w-[56%]">Sakit</td>
              <td className="border border-[#374151] py-[4px] px-2 tabular-nums">
                : &nbsp;{student.attendance.sakit} hari
              </td>
            </tr>
            <tr>
              <td className="border border-[#374151] py-[4px] px-2">Izin</td>
              <td className="border border-[#374151] py-[4px] px-2 tabular-nums">
                : &nbsp;{student.attendance.izin} hari
              </td>
            </tr>
            <tr>
              <td className="border border-[#374151] py-[4px] px-2">Tanpa Keterangan</td>
              <td className="border border-[#374151] py-[4px] px-2 tabular-nums">
                : &nbsp;{student.attendance.tanpaKeterangan} hari
              </td>
            </tr>
          </tbody>
        </table>

        {/* Catatan Wali Kelas */}
        <div className="mt-4">
          <p className="text-[1em] font-bold text-[#111827] mb-1.5">Catatan Wali Kelas</p>
          <div className="border border-[#374151] px-3 py-3 text-[1em] font-bold italic text-[#111827] min-h-[42px]">
            {student.catatan || '-'}
          </div>
        </div>

        {/* Signatures Block */}
        <div className="mt-4 text-[1em] leading-[1.35] text-[#111827]">
          <div className="flex justify-between items-start gap-8">
            {/* Orang Tua / Wali */}
            <div className="pl-1 min-w-[205px]">
              <p>Mengetahui</p>
              <p>Orang Tua/Wali,</p>
              <div className="h-[62px] flex items-end">
                {printOptions.showParentSignLine && (
                  <p className="tracking-widest text-[#374151]">.................................</p>
                )}
              </div>

              {ksSignaturePosition === 'below_parent' && (
                <div className="mt-[10mm]">
                  <p>Mengetahui</p>
                  <p>Kepala Sekolah</p>
                  <div className="my-1.5 h-[56px] flex items-center pl-2">
                    {printOptions.showQrSignatures && (
                      <QrCodeSvg
                        value={kepsekQrPayload}
                        size={54}
                        label={`QR Tanda Tangan ${school.kepalaSekolahNama}`}
                      />
                    )}
                  </div>
                  <p className="font-bold underline decoration-1 underline-offset-2">
                    {school.kepalaSekolahNama || '-'}
                  </p>
                  <p>NIP. {school.kepalaSekolahNip || '-'}</p>
                </div>
              )}
            </div>

            {/* Wali Kelas */}
            <div className="min-w-[205px] pr-2">
              <p>{school.kotaTanggal || '-'}</p>
              <p>Wali Kelas,</p>
              <div className="my-1.5 h-[56px] flex items-center pl-4">
                {printOptions.showQrSignatures && (
                  <QrCodeSvg
                    value={waliQrPayload}
                    size={54}
                    label={`QR Tanda Tangan ${school.waliKelasNama}`}
                  />
                )}
              </div>
              {showWaliName ? (
                <>
                  <p className="font-bold underline decoration-1 underline-offset-2">
                    {school.waliKelasNama || '-'}
                  </p>
                  <p>NIP. {school.waliKelasNip || '-'}</p>
                </>
              ) : (
                <>
                  <p className="tracking-widest text-[#374151]">.................................</p>
                  <p>NIP. ...................................</p>
                </>
              )}

              {ksSignaturePosition === 'below_wali' && (
                <div className="mt-[10mm]">
                  <p>Mengetahui</p>
                  <p>Kepala Sekolah</p>
                  <div className="my-1.5 h-[56px] flex items-center pl-4">
                    {printOptions.showQrSignatures && (
                      <QrCodeSvg
                        value={kepsekQrPayload}
                        size={54}
                        label={`QR Tanda Tangan ${school.kepalaSekolahNama}`}
                      />
                    )}
                  </div>
                  <p className="font-bold underline decoration-1 underline-offset-2">
                    {school.kepalaSekolahNama || '-'}
                  </p>
                  <p>NIP. {school.kepalaSekolahNip || '-'}</p>
                </div>
              )}
            </div>
          </div>

          {/* Kepala Sekolah */}
          {ksSignaturePosition === 'center' && (
            <div className="mt-[10mm] w-full flex flex-col items-center justify-center text-center">
              <p className="text-center">Mengetahui</p>
              <p className="text-center">Kepala Sekolah</p>
              <div className="my-1.5 h-[56px] flex items-center justify-center">
                {printOptions.showQrSignatures && (
                  <QrCodeSvg
                    value={kepsekQrPayload}
                    size={54}
                    label={`QR Tanda Tangan ${school.kepalaSekolahNama}`}
                  />
                )}
              </div>
              <p className="font-bold underline decoration-1 underline-offset-2 text-center">
                {school.kepalaSekolahNama || '-'}
              </p>
              <p className="text-center">NIP. {school.kepalaSekolahNip || '-'}</p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Page Footer */}
      <div className="report-sheet-footer-mono pt-4 mt-4 text-[0.9em] font-bold italic text-black">
        <div className="border-t border-black pt-1.5 flex items-center justify-between">
          <div>
            {effectiveKelas} &nbsp;|&nbsp; {student.name.toUpperCase()} &nbsp;|&nbsp; {student.nis}
          </div>
          <div>Halaman &nbsp;&nbsp;: {pageNumber}</div>
        </div>
      </div>
    </article>
  );
}

interface FragmentGroupProps {
  groupTitle: string;
  items: Subject[];
  student: Student;
  getNextNo: () => number;
}

function FragmentGroup({ groupTitle, items, student, getNextNo }: FragmentGroupProps) {
  return (
    <>
      <tr>
        <td
          colSpan={4}
          className="border border-[#374151] py-[4px] px-2 font-bold text-left text-[#111827]"
        >
          {groupTitle}
        </td>
      </tr>
      {items.map((subj) => {
        const no = getNextNo();
        const scores = student.scores[subj.id];
        const avg = calculateSubjectAverage(scores);
        const details = formatSumatifDetails(scores);

        return (
          <tr key={subj.id}>
            <td className="border border-[#374151] py-[3.5px] px-1.5 text-center tabular-nums align-middle">
              {no}
            </td>
            <td className="border border-[#374151] py-[3.5px] px-2 text-left align-middle">
              {subj.name}
            </td>
            <td className="border border-[#374151] py-[3.5px] px-2 text-center tabular-nums align-middle">
              {formatScore(avg)}
            </td>
            <td className="border border-[#374151] py-[3.5px] px-2 text-left align-middle">
              {details}
            </td>
          </tr>
        );
      })}
    </>
  );
}
