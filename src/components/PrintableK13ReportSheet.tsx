import { Fragment } from 'react';
import { getReportFontSizeClass } from '../constants/defaultData';
import { SchoolConfig, Student } from '../types/sas';
import {
  K13_GROUP_LABELS,
  K13GroupKey,
  K13ReportMeta,
  computeK13Intervals,
  formatK13Score,
  formatSemesterK13Label,
  getDefaultK13KenaikanKelas,
  getK13Predicate,
  isK13SemesterDua,
} from '../utils/k13ReportMeta';
import { QrCodeSvg } from './QrCodeSvg';

interface PrintableK13ReportSheetProps {
  student: Student;
  school: SchoolConfig;
  meta: K13ReportMeta;
  paperSize?: 'A4' | 'F4';
  fontSize?: number;
  startPageNumber?: number;
  showQrSignatures?: boolean;
  showParentSignLine?: boolean;
  showWaliName?: boolean;
}

function K13IdentityHeader({
  student,
  school,
}: {
  student: Student;
  school: SchoolConfig;
}) {
  const effectiveSchoolName = student.namaSekolah || school.namaSekolah || '-';
  const effectiveAddress = student.alamatSekolah || school.alamatSekolah || '-';
  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSemester = formatSemesterK13Label(student.semester || school.semester);
  const effectiveTahun = student.tahunPelajaran || school.tahunPelajaran || '-';

  return (
    <div className="grid grid-cols-[1.6fr_1fr] gap-6 text-[0.98em] leading-[1.42] text-black border-b border-black pb-2 mb-4">
      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className="w-[126px] whitespace-nowrap align-top py-[1px]">Nama Sekolah</td>
            <td className="w-[12px] align-top py-[1px]">:</td>
            <td className="align-top py-[1px] font-semibold uppercase">{effectiveSchoolName}</td>
          </tr>
          <tr>
            <td className="align-top py-[1px]">Alamat</td>
            <td className="align-top py-[1px]">:</td>
            <td className="align-top py-[1px] font-semibold uppercase">{effectiveAddress}</td>
          </tr>
          <tr>
            <td className="align-top py-[1px]">Nama</td>
            <td className="align-top py-[1px]">:</td>
            <td className="align-top py-[1px] font-semibold uppercase">{student.name || '-'}</td>
          </tr>
          <tr>
            <td className="align-top py-[1px] whitespace-nowrap">Nomor Induk/NISN</td>
            <td className="align-top py-[1px]">:</td>
            <td className="align-top py-[1px] font-semibold">
              {student.nis || '-'} / {student.nisn || '-'}
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className="w-[110px] whitespace-nowrap align-top py-[1px]">Kelas</td>
            <td className="w-[12px] align-top py-[1px]">:</td>
            <td className="align-top py-[1px] font-semibold">{effectiveKelas}</td>
          </tr>
          <tr>
            <td className="align-top py-[1px]">Semester</td>
            <td className="align-top py-[1px]">:</td>
            <td className="align-top py-[1px] font-semibold">{effectiveSemester}</td>
          </tr>
          <tr>
            <td className="align-top py-[1px] whitespace-nowrap">Tahun Pelajaran</td>
            <td className="align-top py-[1px]">:</td>
            <td className="align-top py-[1px] font-semibold">{effectiveTahun}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function K13SheetFooter({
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
      <div className="border-t border-black/60 pt-1.5 flex items-center justify-between gap-4 text-[0.84em] font-semibold text-black report-sheet-footer-mono">
        <div className="truncate">
          <span>{effectiveKelas}</span>
          <span className="mx-2 text-black/50">|</span>
          <span className="uppercase">{effectiveName}</span>
          <span className="mx-2 text-black/50">|</span>
          <span>{effectiveNis}</span>
        </div>
        <div className="whitespace-nowrap shrink-0 tabular-nums">
          eRapor SMA <span className="mx-1.5 text-black/50">|</span> Hal{' '}
          <span className="mx-1">:</span> {pageNumber}
        </div>
      </div>
    </div>
  );
}

export function PrintableK13ReportSheet({
  student,
  school,
  meta,
  paperSize = 'A4',
  fontSize = 10,
  startPageNumber = 3,
  showQrSignatures = false,
  showParentSignLine = true,
  showWaliName = true,
}: PrintableK13ReportSheetProps) {
  const intervals = computeK13Intervals(meta.kkm, meta.cMin, meta.intervalStep);
  const effectiveKotaTanggal = meta.kotaTanggal?.trim() || school.kotaTanggal || '-';
  const fontSizeClass = getReportFontSizeClass(fontSize);
  const sheetWidthClass = paperSize === 'F4' ? 'w-[215mm]' : 'w-[210mm]';
  const sheetMinHeightClass = paperSize === 'F4' ? 'min-h-[330mm]' : 'min-h-[297mm]';

  const groupKeys: K13GroupKey[] = ['A', 'B', 'C'];
  const groupedSkills = groupKeys
    .map((group) => ({
      group,
      label: K13_GROUP_LABELS[group],
      items: meta.skills.filter((s) => s.group === group),
    }))
    .filter((g) => g.items.length > 0);

  const ekskulRows = Array.from({ length: Math.max(2, meta.ekskul.length) }, (_, i) => {
    const item = meta.ekskul[i];
    return {
      name: item?.name ?? '',
      predicate: item?.predicate ?? '',
      description: item?.description ?? '',
    };
  });

  const prestasiRows = Array.from({ length: Math.max(2, meta.prestasi.length) }, (_, i) => {
    const item = meta.prestasi[i];
    return {
      jenis: item?.jenis ?? '',
      description: item?.description ?? '',
    };
  });

  const waliQrValue = `VALIDASI eRAPOR K13|WALI KELAS|${school.waliKelasNama}|NIP:${school.waliKelasNip}|${student.name}|${student.nis}`;
  const ksQrValue = `VALIDASI eRAPOR K13|KEPALA SEKOLAH|${school.kepalaSekolahNama}|NIP:${school.kepalaSekolahNip}|${school.namaSekolah}`;

  const page3No = Math.max(1, Math.floor(startPageNumber));
  const page4No = page3No + 1;

  return (
    <div className="space-y-8 print:space-y-0">
      {/* HALAMAN 3: C. KETERAMPILAN & TABEL INTERVAL PREDIKAT */}
      <article
        className={`report-page bg-white text-black mx-auto shadow-md print:shadow-none ${sheetWidthClass} ${sheetMinHeightClass} px-[14mm] py-[13mm] flex flex-col font-report ${fontSizeClass}`}
      >
        <K13IdentityHeader student={student} school={school} />

        <div className="mb-1.5">
          <h2 className="font-bold uppercase tracking-[0.01em] text-[1.03em] text-black">
            C. KETERAMPILAN
          </h2>
          <p className="font-semibold text-[0.98em] mt-0.5 text-black">
            Kriteria Ketuntasan Minimal = {intervals.kkm}
          </p>
        </div>

        <table className="w-full border-collapse border border-black text-[0.92em] leading-[1.28]">
          <thead>
            <tr className="text-center font-bold">
              <th rowSpan={2} className="border border-black px-1.5 py-1.5 w-[34px]">
                No
              </th>
              <th rowSpan={2} className="border border-black px-2 py-1.5 w-[182px]">
                Mata Pelajaran
              </th>
              <th colSpan={3} className="border border-black px-2 py-1">
                Keterampilan
              </th>
            </tr>
            <tr className="text-center font-bold">
              <th className="border border-black px-1.5 py-1 w-[46px]">Nilai</th>
              <th className="border border-black px-1.5 py-1 w-[56px]">Predikat</th>
              <th className="border border-black px-2 py-1">Deskripsi</th>
            </tr>
          </thead>
          <tbody>
            {groupedSkills.map(({ group, label, items }) => (
              <Fragment key={group}>
                <tr>
                  <td
                    colSpan={5}
                    className="border border-black px-2 py-1 font-bold text-black bg-white"
                  >
                    {label}
                  </td>
                </tr>
                {items.map((item, idx) => {
                  const displayPred =
                    item.predicate?.trim() || getK13Predicate(item.score, intervals);
                  return (
                    <tr key={item.id}>
                      <td className="border border-black px-1 py-1 text-center align-middle tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="border border-black px-2 py-1 align-middle font-medium">
                        {item.name || '-'}
                      </td>
                      <td className="border border-black px-1 py-1 text-center align-middle tabular-nums font-medium">
                        {formatK13Score(item.score)}
                      </td>
                      <td className="border border-black px-1 py-1 text-center align-middle font-medium">
                        {displayPred}
                      </td>
                      <td className="border border-black px-2 py-1 align-middle text-[0.94em] leading-[1.24]">
                        {item.description}
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>

        {/* Tabel interval predikat berdasarkan KKM */}
        <div className="mt-4">
          <p className="font-bold text-[0.95em] mb-1">
            Tabel interval predikat berdasarkan KKM
          </p>
          <table className="w-full border-collapse border border-black text-center text-[0.92em]">
            <thead>
              <tr className="font-bold">
                <th rowSpan={2} className="border border-black px-2 py-1 w-[110px]">
                  KKM
                </th>
                <th colSpan={4} className="border border-black px-2 py-1">
                  Predikat
                </th>
              </tr>
              <tr className="font-bold">
                <th className="border border-black px-2 py-1 w-1/4">D</th>
                <th className="border border-black px-2 py-1 w-1/4">C</th>
                <th className="border border-black px-2 py-1 w-1/4">B</th>
                <th className="border border-black px-2 py-1 w-1/4">A</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-black px-2 py-1 font-semibold tabular-nums">
                  {intervals.kkm}
                </td>
                <td className="border border-black px-2 py-1 tabular-nums">
                  Nilai &lt; {intervals.cMin}
                </td>
                <td className="border border-black px-2 py-1 tabular-nums">
                  {intervals.cMin} &lt;= Nilai &lt; {intervals.bMin}
                </td>
                <td className="border border-black px-2 py-1 tabular-nums">
                  {intervals.bMin} &lt;= Nilai &lt; {intervals.aMin}
                </td>
                <td className="border border-black px-2 py-1 tabular-nums">
                  Nilai &gt;= {intervals.aMin}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Tanda tangan Wali Kelas kanan bawah */}
        <div className="mt-5 grid grid-cols-[1.5fr_1fr] text-[0.98em] leading-[1.38]">
          <div />
          <div>
            <p>{effectiveKotaTanggal}</p>
            <p>Wali Kelas,</p>
            {showQrSignatures ? (
              <div className="my-1.5">
                <QrCodeSvg value={waliQrValue} size={54} />
              </div>
            ) : (
              <div className="h-[58px]" />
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
          </div>
        </div>

        <K13SheetFooter student={student} school={school} pageNumber={page3No} />
      </article>

      {/* HALAMAN 4: D. EKSTRAKURIKULER, E. PRESTASI, F. KETIDAKHADIRAN, G. CATATAN, H. TANGGAPAN & TTD */}
      <article
        className={`report-page bg-white text-black mx-auto shadow-md print:shadow-none ${sheetWidthClass} ${sheetMinHeightClass} px-[14mm] py-[13mm] flex flex-col font-report ${fontSizeClass}`}
      >
        <K13IdentityHeader student={student} school={school} />

        {/* D. EKSTRAKURIKULER */}
        <div className="mt-1">
          <h2 className="font-bold uppercase text-[1.01em] mb-1.5">D. EKSTRAKURIKULER</h2>
          <table className="w-full border-collapse border border-black text-[0.94em] leading-[1.32]">
            <thead>
              <tr className="text-center font-bold">
                <th className="border border-black px-1.5 py-1.5 w-[34px]">No</th>
                <th className="border border-black px-2.5 py-1.5 w-[180px]">
                  Kegiatan Ekstrakurikuler
                </th>
                <th className="border border-black px-2 py-1.5 w-[96px]">Predikat</th>
                <th className="border border-black px-2.5 py-1.5">Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {ekskulRows.map((row, idx) => (
                <tr key={idx}>
                  <td className="border border-black px-1.5 py-1.5 text-center align-middle tabular-nums h-[28px]">
                    {idx + 1}
                  </td>
                  <td className="border border-black px-2.5 py-1.5 align-middle">
                    {row.name}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-center align-middle">
                    {row.predicate}
                  </td>
                  <td className="border border-black px-2.5 py-1.5 align-middle">
                    {row.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* E. PRESTASI */}
        <div className="mt-5">
          <h2 className="font-bold uppercase text-[1.01em] mb-1.5">E. PRESTASI</h2>
          <table className="w-full border-collapse border border-black text-[0.94em] leading-[1.32]">
            <thead>
              <tr className="text-center font-bold">
                <th className="border border-black px-1.5 py-1.5 w-[34px]">No</th>
                <th className="border border-black px-2.5 py-1.5 w-[180px]">Jenis Prestasi</th>
                <th className="border border-black px-2.5 py-1.5">Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {prestasiRows.map((row, idx) => (
                <tr key={idx}>
                  <td className="border border-black px-1.5 py-1.5 text-center align-middle tabular-nums h-[28px]">
                    {idx + 1}
                  </td>
                  <td className="border border-black px-2.5 py-1.5 align-middle">
                    {row.jenis}
                  </td>
                  <td className="border border-black px-2.5 py-1.5 align-middle">
                    {row.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* F. KETIDAKHADIRAN */}
        <div className="mt-5">
          <h2 className="font-bold uppercase text-[1.01em] mb-1.5">F. KETIDAKHADIRAN</h2>
          <table className="border-collapse border border-black text-[0.95em] w-[285px]">
            <tbody>
              <tr>
                <td className="border-b border-black px-3 py-1.5 w-[165px]">Sakit</td>
                <td className="border-b border-black px-1 py-1.5 w-[12px] text-center">:</td>
                <td className="border-b border-black px-2 py-1.5 text-right tabular-nums w-[40px]">
                  {meta.sakit}
                </td>
                <td className="border-b border-black px-2.5 py-1.5">hari</td>
              </tr>
              <tr>
                <td className="border-b border-black px-3 py-1.5">Izin</td>
                <td className="border-b border-black px-1 py-1.5 text-center">:</td>
                <td className="border-b border-black px-2 py-1.5 text-right tabular-nums">
                  {meta.izin}
                </td>
                <td className="border-b border-black px-2.5 py-1.5">hari</td>
              </tr>
              <tr>
                <td className="px-3 py-1.5 whitespace-nowrap">Tanpa Keterangan</td>
                <td className="px-1 py-1.5 text-center">:</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{meta.tanpaKeterangan}</td>
                <td className="px-2.5 py-1.5">hari</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* G. CATATAN WALI KELAS */}
        <div className="mt-5">
          <h2 className="font-bold uppercase text-[1.01em] mb-1.5">G. CATATAN WALI KELAS</h2>
          <div className="border border-black min-h-[68px] px-3 py-2 text-[0.96em] leading-[1.4] italic font-semibold whitespace-pre-wrap">
            {meta.catatanWali}
          </div>
        </div>

        {/* H. TANGGAPAN ORANG TUA/WALI */}
        <div className="mt-5">
          <h2 className="font-bold uppercase text-[1.01em] mb-1.5">
            H. TANGGAPAN ORANG TUA/WALI
          </h2>
          <div className="border border-black min-h-[68px] px-3 py-2 text-[0.95em] leading-[1.4] whitespace-pre-wrap">
            {meta.tanggapanOrangTua}
          </div>
        </div>

        {/* KETERANGAN KENAIKAN KELAS (Khusus Semester 2) */}
        {isK13SemesterDua(student.semester || school.semester) && (
          <div className="mt-3.5 border border-black px-5 py-2 text-[0.98em] font-bold text-black">
            <span>Keterangan Kenaikan Kelas :</span>
            <span className="ml-4 uppercase">
              {(
                meta.kenaikanKelas?.trim() ||
                getDefaultK13KenaikanKelas(student.kelas || school.kelas)
              )}
            </span>
          </div>
        )}

        {/* Blok Tanda Tangan */}
        <div className="mt-7 text-[0.98em] leading-[1.38]">
          <div className="grid grid-cols-[1.5fr_1fr]">
            <div>
              <p>Mengetahui</p>
              <p>Orang Tua/Wali,</p>
              <div className="h-[56px]" />
              {showParentSignLine ? (
                <p className="tracking-wider">.................................</p>
              ) : (
                <div className="h-[18px]" />
              )}
            </div>
            <div>
              <p>{effectiveKotaTanggal}</p>
              <p>Wali Kelas,</p>
              {showQrSignatures ? (
                <div className="my-1.5">
                  <QrCodeSvg value={waliQrValue} size={54} />
                </div>
              ) : (
                <div className="h-[56px]" />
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
            </div>
          </div>

          <div className="mt-4 flex flex-col items-center text-center">
            <p>Mengetahui</p>
            <p>Kepala Sekolah</p>
            {showQrSignatures ? (
              <div className="my-1.5">
                <QrCodeSvg value={ksQrValue} size={54} />
              </div>
            ) : (
              <div className="h-[56px]" />
            )}
            <p className="font-bold underline underline-offset-2">
              {school.kepalaSekolahNama || '-'}
            </p>
            <p>NIP. {school.kepalaSekolahNip || '-'}</p>
          </div>
        </div>

        <K13SheetFooter student={student} school={school} pageNumber={page4No} />
      </article>
    </div>
  );
}
