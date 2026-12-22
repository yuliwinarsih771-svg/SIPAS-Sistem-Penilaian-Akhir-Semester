import { Fragment } from 'react';
import {
  getIpaComponentSubjects,
  getIpsComponentSubjects,
  getReportFontSizeClass,
  isIpaCombinedSubject,
  isIpsCombinedSubject,
  isPilihanSubject,
  PILIHAN_SUBJECT_GROUP,
} from '../constants/defaultData';
import { SchoolConfig, Student, Subject } from '../types/sas';
import {
  formatFinalScore,
  getFinalSubjectScore,
  resolveCompetencyNote,
} from '../utils/calculations';
import { getDefaultKenaikanKelas, isSemesterSatu } from '../utils/kelasXReportMeta';
import { KsSignaturePosition } from '../utils/printLayoutSettings';
import { QrCodeSvg } from './QrCodeSvg';

interface PrintableKelasXReportSheetProps {
  student: Student;
  school: SchoolConfig;
  subjects: Subject[];
  paperSize?: 'A4' | 'F4';
  fontSize?: number;
  showQrSignatures?: boolean;
  showParentSignLine?: boolean;
  startPageNumber?: number;
  kenaikanKelas?: string;
  showKenaikanKelas?: boolean;
  ekskulPredicates?: string[];
  ksSignaturePosition?: KsSignaturePosition;
  showWaliName?: boolean;
}

function KelasXIdentityHeader({
  student,
  school,
}: {
  student: Student;
  school: SchoolConfig;
}) {
  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSchoolName = student.namaSekolah || school.namaSekolah || '-';
  const effectiveAddress = student.alamatSekolah || school.alamatSekolah || '-';
  const effectiveFase = student.fase || school.fase || 'E';
  const effectiveSemester = student.semester || school.semester || '2';
  const effectiveTahun = student.tahunPelajaran || school.tahunPelajaran || '-';

  return (
    <div className="grid grid-cols-[1.58fr_1fr] gap-6 text-[1.02em] leading-[1.45] text-black mb-4">
      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className="w-[104px] whitespace-nowrap align-top py-[1px]">Nama</td>
            <td className="w-[12px] align-top py-[1px]">:</td>
            <td className="align-top py-[1px] uppercase">{student.name || '-'}</td>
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
            <td className="w-[104px] whitespace-nowrap align-top py-[1px]">Kelas</td>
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
  );
}

function KelasXSheetFooter({
  student,
  school,
  pageNumber,
}: {
  student: Student;
  school: SchoolConfig;
  pageNumber: number;
}) {
  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveName = (student.name || '-').toUpperCase();
  const effectiveNis = student.nis || '-';

  return (
    <div className="mt-auto pt-3">
      <div className="border-t border-black/50 pt-1.5 flex items-center justify-between gap-4 text-[0.88em] text-black report-sheet-footer-mono">
        <div className="truncate">
          <span>{effectiveKelas}</span>
          <span className="mx-2 text-black/50">|</span>
          <span className="uppercase">{effectiveName}</span>
          <span className="mx-2 text-black/50">|</span>
          <span>{effectiveNis}</span>
        </div>
        <div className="whitespace-nowrap shrink-0 tabular-nums">
          Halaman <span className="mx-2">:</span> {pageNumber}
        </div>
      </div>
    </div>
  );
}

export function PrintableKelasXReportSheet({
  student,
  school,
  subjects,
  paperSize = 'A4',
  fontSize = 10.5,
  showQrSignatures = false,
  showParentSignLine = true,
  startPageNumber = 1,
  kenaikanKelas,
  showKenaikanKelas,
  ekskulPredicates = [],
  ksSignaturePosition = 'center',
  showWaliName = true,
}: PrintableKelasXReportSheetProps) {
  const enrolledSet = new Set(
    student.enrolledSubjectIds && student.enrolledSubjectIds.length > 0
      ? student.enrolledSubjectIds
      : subjects.map((s) => s.id)
  );

  const activeSubjects = subjects.filter((s) => enrolledSet.has(s.id));
  const ipaComponents = getIpaComponentSubjects(subjects);
  const ipsComponents = getIpsComponentSubjects(subjects);
  const umumSubjects = activeSubjects.filter(
    (s) => !isPilihanSubject(s) || isIpaCombinedSubject(s) || isIpsCombinedSubject(s)
  );
  const pilihanSubjects = activeSubjects.filter(
    (s) => isPilihanSubject(s) && !isIpaCombinedSubject(s) && !isIpsCombinedSubject(s)
  );

  const groups: { title: string; list: Subject[] }[] = [];
  if (umumSubjects.length > 0) {
    groups.push({ title: 'A. Kelompok Mata Pelajaran Umum', list: umumSubjects });
  }
  if (pilihanSubjects.length > 0) {
    groups.push({
      title: `B. ${PILIHAN_SUBJECT_GROUP}`,
      list: pilihanSubjects,
    });
  }

  const fontSizeClass = getReportFontSizeClass(fontSize);
  const sheetWidthClass = paperSize === 'F4' ? 'w-[215mm]' : 'w-[210mm]';
  const sheetMinHeightClass = paperSize === 'F4' ? 'min-h-[330mm]' : 'min-h-[297mm]';

  const rawEkskul = student.ekstrakurikuler ?? [];
  const paddedEkskulCount = Math.max(2, rawEkskul.length);
  const ekskulDisplayRows = Array.from({ length: paddedEkskulCount }, (_, i) => ({
    name: rawEkskul[i]?.name ?? '',
    predicate: ekskulPredicates[i] ?? '',
    description: rawEkskul[i]?.description ?? '',
  }));

  const effectiveSemester = student.semester || school.semester || '2';
  const shouldShowKenaikan =
    typeof showKenaikanKelas === 'boolean'
      ? showKenaikanKelas
      : !isSemesterSatu(effectiveSemester);
  const effectiveKenaikan =
    kenaikanKelas?.trim() || getDefaultKenaikanKelas(student.kelas || school.kelas);

  const sakitCount = Math.max(0, Math.floor(Number(student.attendance?.sakit) || 0));
  const izinCount = Math.max(0, Math.floor(Number(student.attendance?.izin) || 0));
  const alphaCount = Math.max(0, Math.floor(Number(student.attendance?.tanpaKeterangan) || 0));

  const waliQrValue = `Dokumen sah Rapor ${school.namaSekolah} | ${student.name} (${student.nis}) | Wali Kelas: ${school.waliKelasNama} | NIP: ${school.waliKelasNip}`;
  const ksQrValue = `Dokumen sah Rapor ${school.namaSekolah} | ${student.name} (${student.nis}) | Kepala Sekolah: ${school.kepalaSekolahNama} | NIP: ${school.kepalaSekolahNip}`;

  return (
    <div className="report-student-bundle space-y-6 print:space-y-0">
      {/* HALAMAN 1: LAPORAN HASIL BELAJAR */}
      <article
        className={`report-sheet ${sheetWidthClass} ${sheetMinHeightClass} mx-auto bg-white text-black shadow-md border border-slate-300 px-[13mm] py-[12mm] flex flex-col ${fontSizeClass}`}
      >
        <KelasXIdentityHeader student={student} school={school} />

        <h2 className="text-center font-bold text-[1.28em] tracking-wide uppercase text-black my-3">
          LAPORAN HASIL BELAJAR
        </h2>

        <table className="w-full border-collapse border border-black text-[0.98em] text-black">
          <thead>
            <tr className="bg-white">
              <th className="border border-black py-1.5 px-2 w-[36px] text-center font-bold">
                No
              </th>
              <th className="border border-black py-1.5 px-2.5 w-[178px] text-center font-bold">
                Mata Pelajaran
              </th>
              <th className="border border-black py-1.5 px-2 w-[72px] text-center font-bold leading-tight">
                Nilai Akhir
              </th>
              <th className="border border-black py-1.5 px-2.5 text-center font-bold">
                Capaian Kompetensi
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="border border-black py-6 px-4 text-center text-black/70"
                >
                  Belum ada mata pelajaran yang dipilih untuk siswa ini.
                </td>
              </tr>
            ) : (
              groups.map((grp) => (
                <Fragment key={grp.title}>
                  <tr>
                    <td
                      colSpan={4}
                      className="border border-black py-1.5 px-2 font-bold text-left bg-white"
                    >
                      {grp.title}
                    </td>
                  </tr>
                  {grp.list.map((subj, idx) => {
                    let finalScore = getFinalSubjectScore(student, subj.id);
                    if (finalScore === null && isIpaCombinedSubject(subj)) {
                      const compScores = ipaComponents
                        .map((comp) => getFinalSubjectScore(student, comp.id))
                        .filter((v): v is number => v !== null);
                      if (compScores.length > 0) {
                        finalScore = Math.round(
                          compScores.reduce((sum, n) => sum + n, 0) / compScores.length
                        );
                      }
                    } else if (finalScore === null && isIpsCombinedSubject(subj)) {
                      const compScores = ipsComponents
                        .map((comp) => getFinalSubjectScore(student, comp.id))
                        .filter((v): v is number => v !== null);
                      if (compScores.length > 0) {
                        finalScore = Math.round(
                          compScores.reduce((sum, n) => sum + n, 0) / compScores.length
                        );
                      }
                    }
                    const note = resolveCompetencyNote(
                      subj.name,
                      student.competencyNotes?.[subj.id],
                      finalScore,
                      school.kkmDefault
                    );
                    const displayNo = idx + 1;
                    return (
                      <tr key={subj.id}>
                        <td className="border border-black py-2 px-1.5 text-center align-middle tabular-nums">
                          {displayNo}
                        </td>
                        <td className="border border-black py-2 px-2.5 text-left align-middle leading-[1.3]">
                          {subj.name}
                        </td>
                        <td className="border border-black py-2 px-2 text-center align-middle tabular-nums">
                          {finalScore !== null ? formatFinalScore(finalScore) : '-'}
                        </td>
                        <td className="border border-black py-2 px-2.5 text-left align-middle leading-[1.35] whitespace-pre-line">
                          {note || '\u00A0'}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))
            )}
          </tbody>
        </table>

        <KelasXSheetFooter
          student={student}
          school={school}
          pageNumber={startPageNumber}
        />
      </article>

      {/* HALAMAN 2: Ekstrakurikuler (4 kolom), Ketidakhadiran, Catatan, Kenaikan Kelas & Tanda Tangan */}
      <article
        className={`report-sheet ${sheetWidthClass} ${sheetMinHeightClass} mx-auto bg-white text-black shadow-md border border-slate-300 px-[13mm] py-[12mm] flex flex-col ${fontSizeClass}`}
      >
        <KelasXIdentityHeader student={student} school={school} />

        {/* Kotak Kokurikuler */}
        <table className="w-full border-collapse border border-black text-[0.98em] leading-[1.4] text-black mt-2 mb-5">
          <thead>
            <tr>
              <th className="border border-black py-1.5 px-2 text-center font-bold text-black">
                Kokurikuler
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black px-3 py-2.5 text-left whitespace-pre-line align-top min-h-[64px]">
                {student.kokurikuler?.trim() || '-'}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Tabel Kegiatan Ekstrakurikuler 4 Kolom */}
        <table className="w-full border-collapse border border-black text-[0.98em] text-black mb-5">
          <thead>
            <tr>
              <th className="border border-black py-1.5 px-2 w-[36px] text-center font-bold">
                No
              </th>
              <th className="border border-black py-1.5 px-2.5 w-[210px] text-center font-bold">
                Kegiatan Ekstrakurikuler
              </th>
              <th className="border border-black py-1.5 px-2 w-[108px] text-center font-bold">
                Predikat
              </th>
              <th className="border border-black py-1.5 px-2.5 text-center font-bold">
                Keterangan
              </th>
            </tr>
          </thead>
          <tbody>
            {ekskulDisplayRows.map((row, idx) => (
              <tr key={idx}>
                <td className="border border-black py-2 px-1.5 text-center align-top tabular-nums">
                  {idx + 1}
                </td>
                <td className="border border-black py-2 px-2.5 align-top">
                  {row.name || '\u00A0'}
                </td>
                <td className="border border-black py-2 px-2 text-center align-top">
                  {row.predicate || '\u00A0'}
                </td>
                <td className="border border-black py-2 px-2.5 align-top">
                  {row.description || '\u00A0'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Tabel Ketidakhadiran (setengah lebar di sebelah kiri) */}
        <table className="w-[52%] min-w-[260px] border-collapse border border-black text-[0.98em] text-black mb-6">
          <tbody>
            <tr>
              <td className="border border-black py-1.5 px-2.5 w-[55%]">Sakit</td>
              <td className="border border-black py-1.5 px-2.5 tabular-nums">
                : &nbsp;{sakitCount} hari
              </td>
            </tr>
            <tr>
              <td className="border border-black py-1.5 px-2.5">Izin</td>
              <td className="border border-black py-1.5 px-2.5 tabular-nums">
                : &nbsp;{izinCount} hari
              </td>
            </tr>
            <tr>
              <td className="border border-black py-1.5 px-2.5">Tanpa Keterangan</td>
              <td className="border border-black py-1.5 px-2.5 tabular-nums">
                : &nbsp;{alphaCount} hari
              </td>
            </tr>
          </tbody>
        </table>

        {/* Catatan Wali Kelas */}
        <div className="mb-5">
          <p className="font-bold text-[1.0em] mb-2">Catatan Wali Kelas</p>
          <div className="border border-black px-3 py-2.5 min-h-[72px] whitespace-pre-line leading-[1.45]">
            {student.catatan?.trim() || '\u00A0'}
          </div>
        </div>

        {/* Keterangan Kenaikan Kelas (disembunyikan otomatis saat Semester 1 / Ganjil) */}
        {shouldShowKenaikan && (
          <div className="border border-black px-3 py-2 text-center font-bold text-[1.0em] mb-8">
            Keterangan Kenaikan Kelas : {effectiveKenaikan}
          </div>
        )}

        {/* Tanda Tangan 3 Pihak sesuai Scan x-2 */}
        <div className="text-[0.98em] text-black leading-[1.45] space-y-6">
          <div className="grid grid-cols-2 gap-10">
            <div>
              <p>Mengetahui</p>
              <p>Orang Tua/Wali,</p>
              <div className="h-[62px] flex items-end">
                {showParentSignLine && (
                  <p className="tracking-wider">........................................</p>
                )}
              </div>

              {ksSignaturePosition === 'below_parent' && (
                <div className="mt-8">
                  <p>Mengetahui</p>
                  <p>Kepala Sekolah</p>
                  {showQrSignatures ? (
                    <div className="my-1.5">
                      <QrCodeSvg value={ksQrValue} size={58} />
                    </div>
                  ) : (
                    <div className="h-[62px]" />
                  )}
                  <p className="font-bold underline underline-offset-2">
                    {school.kepalaSekolahNama || '-'}
                  </p>
                  <p>NIP. {school.kepalaSekolahNip || '-'}</p>
                </div>
              )}
            </div>
            <div className="pl-12">
              <p>{school.kotaTanggal || '-'}</p>
              <p>Wali Kelas</p>
              {showQrSignatures ? (
                <div className="my-1.5">
                  <QrCodeSvg value={waliQrValue} size={58} />
                </div>
              ) : (
                <div className="h-[62px]" />
              )}
              {showWaliName ? (
                <>
                  <p className="font-bold underline underline-offset-2">
                    {school.waliKelasNama || '-'}
                  </p>
                  <p>NIP. {school.waliKelasNip || '-'}</p>
                </>
              ) : (
                <>
                  <p className="tracking-wider">........................................</p>
                  <p>NIP. ...................................</p>
                </>
              )}

              {ksSignaturePosition === 'below_wali' && (
                <div className="mt-8">
                  <p>Mengetahui</p>
                  <p>Kepala Sekolah</p>
                  {showQrSignatures ? (
                    <div className="my-1.5">
                      <QrCodeSvg value={ksQrValue} size={58} />
                    </div>
                  ) : (
                    <div className="h-[62px]" />
                  )}
                  <p className="font-bold underline underline-offset-2">
                    {school.kepalaSekolahNama || '-'}
                  </p>
                  <p>NIP. {school.kepalaSekolahNip || '-'}</p>
                </div>
              )}
            </div>
          </div>

          {ksSignaturePosition === 'center' && (
            <div className="flex justify-center pt-1">
              <div className="min-w-[230px] text-left">
                <p>Mengetahui</p>
                <p>Kepala Sekolah</p>
                {showQrSignatures ? (
                  <div className="my-1.5">
                    <QrCodeSvg value={ksQrValue} size={58} />
                  </div>
                ) : (
                  <div className="h-[62px]" />
                )}
                <p className="font-bold underline underline-offset-2">
                  {school.kepalaSekolahNama || '-'}
                </p>
                <p>NIP. {school.kepalaSekolahNip || '-'}</p>
              </div>
            </div>
          )}
        </div>

        <KelasXSheetFooter
          student={student}
          school={school}
          pageNumber={startPageNumber + 1}
        />
      </article>
    </div>
  );
}
