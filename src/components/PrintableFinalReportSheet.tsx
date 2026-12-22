import { Fragment } from 'react';
import { PrintOptions, SchoolConfig, Student, Subject } from '../types/sas';
import {
  getReportFontSizeClass,
  isPilihanSubject,
  PILIHAN_SUBJECT_GROUP,
  WAJIB_SUBJECT_GROUP,
} from '../constants/defaultData';
import {
  formatFinalScore,
  formatScore,
  getFinalSubjectScore,
  groupSubjects,
  resolveCompetencyNote,
} from '../utils/calculations';
import { KsSignaturePosition } from '../utils/printLayoutSettings';
import { QrCodeSvg } from './QrCodeSvg';

interface PrintableFinalReportSheetProps {
  student: Student;
  school: SchoolConfig;
  subjects: Subject[];
  printOptions: PrintOptions;
  startPageNumber?: number;
  ksSignaturePosition?: KsSignaturePosition;
  showWaliName?: boolean;
}

interface NumberedSubjectRow {
  subject: Subject;
  groupTitle: string;
  showGroupHeader: boolean;
  no: number;
}

function StudentIdentityHeader({
  student,
  school,
}: {
  student: Student;
  school: SchoolConfig;
}) {
  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSchoolName = student.namaSekolah || school.namaSekolah || '-';
  const effectiveAddress = student.alamatSekolah || school.alamatSekolah || '-';
  const effectiveFase = student.fase || school.fase || '-';
  const effectiveSemester = student.semester || school.semester || '-';
  const effectiveTahun = student.tahunPelajaran || school.tahunPelajaran || '-';

  return (
    <div className="grid grid-cols-[1.68fr_1fr] gap-6 text-[1.05em] leading-[1.48] text-black mb-3.5">
      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className="w-[98px] whitespace-nowrap align-top py-[1px]">Nama Murid</td>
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
            <td className="align-top py-[1px]">Sekolah</td>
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
            <td className="w-[98px] whitespace-nowrap align-top py-[1px]">Kelas</td>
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
            <td className="align-top py-[1px]">Tahun Ajaran</td>
            <td className="align-top py-[1px]">:</td>
            <td className="align-top py-[1px]">{effectiveTahun}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function SubjectScoresTable({
  rows,
  student,
  kkmDefault,
  spaciousRows = false,
  averageRow,
}: {
  rows: NumberedSubjectRow[];
  student: Student;
  kkmDefault: number;
  spaciousRows?: boolean;
  averageRow?: {
    show: boolean;
    finalAvg: number | null;
    finalCount: number;
  };
}) {
  const rowPadClass = spaciousRows ? 'py-[7px]' : 'py-[6px]';

  return (
    <table className="w-full border-collapse border border-black text-[1em] leading-[1.32]">
      <thead>
        <tr className="bg-white font-bold text-black">
          <th className="border border-black py-[6px] px-1.5 text-center w-[32px]">No</th>
          <th className="border border-black py-[6px] px-2 text-center w-[148px]">
            Mata Pelajaran
          </th>
          <th className="border border-black py-[6px] px-1.5 text-center w-[78px] whitespace-nowrap">
            Nilai Akhir
          </th>
          <th className="border border-black py-[6px] px-2 text-center">
            Capaian Kompetensi
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const finalScore = getFinalSubjectScore(student, row.subject.id);
          const competency =
            resolveCompetencyNote(
              row.subject.name,
              student.competencyNotes?.[row.subject.id],
              finalScore,
              kkmDefault
            ) || '-';

          return (
            <Fragment key={row.subject.id}>
              {row.showGroupHeader && (
                <tr>
                  <td
                    colSpan={4}
                    className="border border-black py-[5px] px-2 font-bold text-left text-black"
                  >
                    {row.groupTitle}
                  </td>
                </tr>
              )}
              <tr>
                <td
                  className={`border border-black ${rowPadClass} px-1.5 text-center tabular-nums align-middle`}
                >
                  {row.no}
                </td>
                <td
                  className={`border border-black ${rowPadClass} px-2 text-left align-middle`}
                >
                  {row.subject.name}
                </td>
                <td
                  className={`border border-black ${rowPadClass} px-1.5 text-center tabular-nums align-middle`}
                >
                  {formatFinalScore(finalScore)}
                </td>
                <td
                  className={`border border-black ${rowPadClass} px-2.5 text-justify align-middle whitespace-pre-line leading-[1.35]`}
                >
                  {competency}
                </td>
              </tr>
            </Fragment>
          );
        })}

        {averageRow?.show && (
          <tr className="font-bold">
            <td
              colSpan={2}
              className="border border-black py-[5px] px-2 text-left text-black"
            >
              Rata-rata Nilai Akhir Siswa
            </td>
            <td className="border border-black py-[5px] px-2 text-center tabular-nums text-black">
              {formatScore(averageRow.finalAvg)}
            </td>
            <td className="border border-black py-[5px] px-2.5 text-left text-black font-normal">
              Rata-rata dari {averageRow.finalCount} mata pelajaran
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function KokurikulerBox({ student }: { student: Student }) {
  return (
    <table className="w-full border-collapse border border-black text-[1em] leading-[1.4] mt-4">
      <thead>
        <tr>
          <th className="border border-black py-[5px] px-2 text-center font-bold text-black">
            Kokurikuler
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="border border-black px-3 py-3 text-left whitespace-pre-line align-top min-h-[76px]">
            {student.kokurikuler?.trim() || '-'}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function SheetFooter({
  kelas,
  studentName,
  nis,
  pageNumber,
}: {
  kelas: string;
  studentName: string;
  nis: string;
  pageNumber: number;
}) {
  return (
    <div className="report-sheet-footer-mono pt-4 mt-auto text-[0.9em] font-bold italic text-black">
      <div className="border-t border-black pt-1.5 flex items-center justify-between">
        <div>
          {kelas} &nbsp;|&nbsp; {studentName.toUpperCase()} &nbsp;|&nbsp; {nis}
        </div>
        <div>Halaman &nbsp;&nbsp;: {pageNumber}</div>
      </div>
    </div>
  );
}

export function PrintableFinalReportSheet({
  student,
  school,
  subjects,
  printOptions,
  startPageNumber = 1,
  ksSignaturePosition = 'center',
  showWaliName = true,
}: PrintableFinalReportSheetProps) {
  const enrolledSet =
    student.enrolledSubjectIds && student.enrolledSubjectIds.length > 0
      ? new Set(student.enrolledSubjectIds)
      : null;
  const visibleSubjects = enrolledSet
    ? subjects.filter((s) => enrolledSet.has(s.id))
    : subjects;
  const normalizedForRapor = visibleSubjects.map((s) =>
    isPilihanSubject(s)
      ? { ...s, group: PILIHAN_SUBJECT_GROUP }
      : s.group.toLowerCase().includes('wajib')
        ? s
        : { ...s, group: WAJIB_SUBJECT_GROUP }
  );
  const orderedForRapor = [
    ...normalizedForRapor.filter((s) => !isPilihanSubject(s)),
    ...normalizedForRapor.filter((s) => isPilihanSubject(s)),
  ];
  const grouped = groupSubjects(orderedForRapor);

  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSchoolName = student.namaSekolah || school.namaSekolah || '-';

  let finalSum = 0;
  let finalCount = 0;
  for (const subj of visibleSubjects) {
    const val = getFinalSubjectScore(student, subj.id);
    if (val !== null) {
      finalSum += val;
      finalCount += 1;
    }
  }
  const finalAvg = finalCount > 0 ? finalSum / finalCount : null;

  const flattenedRows: NumberedSubjectRow[] = [];
  let generalRowNo = 0;
  for (const grp of grouped) {
    const isChoiceGroup = grp.group.toLowerCase().includes('pilihan');
    let choiceNo = 0;
    const showGroupHeader = grouped.length > 1 || isChoiceGroup || grp.group.toLowerCase().includes('wajib');
    grp.items.forEach((subj, idx) => {
      flattenedRows.push({
        subject: subj,
        groupTitle: grp.group,
        showGroupHeader: showGroupHeader && idx === 0,
        no: isChoiceGroup ? ++choiceNo : ++generalRowNo,
      });
    });
  }

  // Match exact 3-page layout: subjects 1..8 on Halaman 1, Row 9+ (e.g. Muatan Lokal) & Mata Pelajaran Pilihan (1..5) + Kokurikuler on Halaman 2
  const page1Limit = 8;
  const needsTwoAcademicPages = flattenedRows.length > page1Limit;
  const page1Rows = needsTwoAcademicPages ? flattenedRows.slice(0, page1Limit) : flattenedRows;
  const page2Rows = needsTwoAcademicPages ? flattenedRows.slice(page1Limit) : [];

  const waliQrPayload = `Wali Kelas: ${school.waliKelasNama} | NIP: ${school.waliKelasNip} | Siswa: ${student.name} (${student.nis}) | Kelas: ${effectiveKelas} | Rerata: ${formatScore(finalAvg)}`;
  const kepsekQrPayload = `Kepala Sekolah: ${school.kepalaSekolahNama} | NIP: ${school.kepalaSekolahNip} | Sekolah: ${effectiveSchoolName} | Siswa: ${student.name} (${student.nis})`;

  const rawEkskul = student.ekstrakurikuler ?? [];
  const ekskulDisplayRows =
    rawEkskul.length >= 2
      ? rawEkskul
      : [
          ...rawEkskul,
          ...Array.from({ length: 2 - rawEkskul.length }, () => ({
            name: '',
            description: '',
          })),
        ];

  const fontClass = getReportFontSizeClass(printOptions.fontSize);
  const sheetClass = `${
    printOptions.paperSize === 'F4'
      ? 'w-[215mm] min-h-[330mm] px-[14mm] py-[11mm]'
      : 'w-[210mm] min-h-[297mm] px-[14mm] py-[11mm]'
  } ${fontClass}`;

  const lastAcademicPageNo = needsTwoAcademicPages ? startPageNumber + 1 : startPageNumber;
  const closingPageNo = lastAcademicPageNo + 1;

  return (
    <>
      {/* Page 1: LAPORAN HASIL BELAJAR + Mandatory Subjects on Halaman 1 */}
      <article
        className={`report-sheet mx-auto bg-white text-black flex flex-col justify-between shadow-sm border border-slate-300 print:border-0 print:shadow-none ${sheetClass}`}
      >
        <div>
          <StudentIdentityHeader student={student} school={school} />

          <h1 className="text-center text-[1.285em] font-bold tracking-[0.02em] uppercase text-black mt-3 mb-3">
            LAPORAN HASIL BELAJAR
          </h1>

          <SubjectScoresTable
            rows={page1Rows}
            student={student}
            kkmDefault={school.kkmDefault}
            spaciousRows={needsTwoAcademicPages}
            averageRow={
              !needsTwoAcademicPages
                ? {
                    show: printOptions.showOverallAverageRow,
                    finalAvg,
                    finalCount,
                  }
                : undefined
            }
          />

          {!needsTwoAcademicPages && <KokurikulerBox student={student} />}
        </div>

        <SheetFooter
          kelas={effectiveKelas}
          studentName={student.name}
          nis={student.nis}
          pageNumber={startPageNumber}
        />
      </article>

      {/* Page 2 (when > 8 subjects): Continuation + Mata Pelajaran Pilihan + Kokurikuler */}
      {needsTwoAcademicPages && (
        <article
          className={`report-sheet mx-auto bg-white text-black flex flex-col justify-between shadow-sm border border-slate-300 print:border-0 print:shadow-none ${sheetClass}`}
        >
          <div>
            <StudentIdentityHeader student={student} school={school} />

            <SubjectScoresTable
              rows={page2Rows}
              student={student}
              kkmDefault={school.kkmDefault}
              averageRow={{
                show: printOptions.showOverallAverageRow,
                finalAvg,
                finalCount,
              }}
            />

            <KokurikulerBox student={student} />
          </div>

          <SheetFooter
            kelas={effectiveKelas}
            studentName={student.name}
            nis={student.nis}
            pageNumber={startPageNumber + 1}
          />
        </article>
      )}

      {/* Closing Page (Page 3): Ekstrakurikuler, Ketidakhadiran, Catatan Wali Kelas, Tanggapan Orang Tua & Tanda Tangan */}
      <article
        className={`report-sheet mx-auto bg-white text-black flex flex-col justify-between shadow-sm border border-slate-300 print:border-0 print:shadow-none ${sheetClass}`}
      >
        <div>
          <StudentIdentityHeader student={student} school={school} />

          {/* Ekstrakurikuler Table */}
          <table className="w-full border-collapse border border-black text-[1em] leading-[1.3]">
            <thead>
              <tr className="font-bold text-black">
                <th className="border border-black py-[5px] px-1.5 text-center w-[32px]">
                  No
                </th>
                <th className="border border-black py-[5px] px-2 text-center w-[220px]">
                  Ekstrakurikuler
                </th>
                <th className="border border-black py-[5px] px-2 text-center">Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {ekskulDisplayRows.map((item, idx) => (
                <tr key={idx}>
                  <td className="border border-black py-[5px] px-1.5 text-center tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="border border-black py-[5px] px-2 text-left">
                    {item.name || '\u00A0'}
                  </td>
                  <td className="border border-black py-[5px] px-2 text-left">
                    {item.description || '\u00A0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Ketidakhadiran & Catatan Wali Kelas Side-by-Side */}
          <div className="mt-4 grid grid-cols-[1fr_1.75fr] gap-5 items-stretch text-[1em]">
            <table className="w-full border-collapse border border-black">
              <thead>
                <tr>
                  <th
                    colSpan={2}
                    className="border border-black py-[5px] px-2 text-center font-bold text-black"
                  >
                    Ketidakhadiran
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-black py-[4px] px-2 w-[56%]">Sakit</td>
                  <td className="border border-black py-[4px] px-2 tabular-nums">
                    : &nbsp;{student.attendance.sakit} hari
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-[4px] px-2">Izin</td>
                  <td className="border border-black py-[4px] px-2 tabular-nums">
                    : &nbsp;{student.attendance.izin} hari
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-[4px] px-2">Tanpa Keterangan</td>
                  <td className="border border-black py-[4px] px-2 tabular-nums">
                    : &nbsp;{student.attendance.tanpaKeterangan} hari
                  </td>
                </tr>
              </tbody>
            </table>

            <table className="w-full border-collapse border border-black">
              <thead>
                <tr>
                  <th className="border border-black py-[5px] px-2 text-center font-bold text-black h-[26px]">
                    Catatan Wali Kelas
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-black px-2.5 py-2.5 text-left align-middle whitespace-pre-line">
                    {student.catatan || '-'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Tanggapan Orang Tua/Wali Murid */}
          <table className="w-full border-collapse border border-black text-[1em] mt-4">
            <thead>
              <tr>
                <th className="border border-black py-[5px] px-2 text-center font-bold text-black">
                  Tanggapan Orang Tua/Wali Murid
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-black px-3 py-2.5 align-top whitespace-pre-line h-[76px]">
                  {student.tanggapanOrangTua?.trim() || '\u00A0'}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Signatures Block */}
          <div className="mt-6 text-[1em] leading-[1.35] text-black">
            <div className="flex justify-between items-start gap-8">
              <div className="pl-2 min-w-[205px]">
                <p className="mt-[14px]">Orang Tua Murid</p>
                <div className="h-[64px] flex items-end">
                  {printOptions.showParentSignLine && (
                    <p className="tracking-widest text-black">.................................</p>
                  )}
                </div>

                {ksSignaturePosition === 'below_parent' && (
                  <div className="mt-[10mm]">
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
                    <p>NIP {school.kepalaSekolahNip || '-'}</p>
                  </div>
                )}
              </div>

              <div className="min-w-[205px] pr-2">
                <p>{school.kotaTanggal || '-'}</p>
                <p>Wali Kelas</p>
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
                    <p>NIP {school.waliKelasNip || '-'}</p>
                  </>
                ) : (
                  <>
                    <p className="tracking-widest text-black">.................................</p>
                    <p>NIP ...................................</p>
                  </>
                )}

                {ksSignaturePosition === 'below_wali' && (
                  <div className="mt-[10mm]">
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
                    <p>NIP {school.kepalaSekolahNip || '-'}</p>
                  </div>
                )}
              </div>
            </div>

            {ksSignaturePosition === 'center' && (
              <div className="mt-[10mm] w-full flex flex-col items-center justify-center text-center">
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
                <p className="text-center">NIP {school.kepalaSekolahNip || '-'}</p>
              </div>
            )}
          </div>
        </div>

        <SheetFooter
          kelas={effectiveKelas}
          studentName={student.name}
          nis={student.nis}
          pageNumber={closingPageNo}
        />
      </article>
    </>
  );
}
