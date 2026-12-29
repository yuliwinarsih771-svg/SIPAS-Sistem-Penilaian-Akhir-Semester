import { SchoolConfig } from '../types/sas';
import { IdentitasSiswaMeta, formatNisNisnCombined } from '../utils/identitasSiswaMeta';
import { QrCodeSvg } from './QrCodeSvg';

interface PrintableIdentitasSiswaSheetProps {
  meta: IdentitasSiswaMeta;
  school: SchoolConfig;
  paperSize?: 'A4' | 'F4';
  fontSize?: number;
  showPhotoFrame?: boolean;
  showQrSignatures?: boolean;
}

interface IdentityRow {
  no?: string;
  label: string;
  value?: string;
  hideColon?: boolean;
  colonInLabel?: boolean;
  subIndent?: boolean;
  multiline?: boolean;
  extraBottomSpace?: boolean;
}

export function PrintableIdentitasSiswaSheet({
  meta,
  school,
  paperSize = 'A4',
  fontSize = 11,
  showPhotoFrame = true,
  showQrSignatures = false,
}: PrintableIdentitasSiswaSheetProps) {
  const sheetWidth = paperSize === 'F4' ? '215mm' : '210mm';
  const sheetMinHeight = paperSize === 'F4' ? '330mm' : '297mm';

  const effectiveKotaTanggal = meta.kotaTanggal.trim() || school.kotaTanggal || '';
  const effectiveKepalaNama = school.kepalaSekolahNama || '-';
  const effectiveKepalaNip = school.kepalaSekolahNip || '-';

  const rows: IdentityRow[] = [
    {
      no: '1.',
      label: 'Nama Lengkap Peserta Didik',
      value: (meta.namaLengkap || '').toUpperCase(),
    },
    {
      no: '2.',
      label: 'Nomor Induk/NISN',
      value: formatNisNisnCombined(meta.nis, meta.nisn),
    },
    {
      no: '3.',
      label: 'Tempat ,Tanggal Lahir',
      value: meta.tempatTanggalLahir,
    },
    {
      no: '4.',
      label: 'Jenis Kelamin',
      value: meta.jenisKelamin,
    },
    {
      no: '5.',
      label: 'Agama',
      value: meta.agama,
    },
    {
      no: '6.',
      label: 'Status dalam Keluarga',
      value: meta.statusDalamKeluarga,
    },
    {
      no: '7.',
      label: 'Anak ke',
      value: meta.anakKe,
    },
    {
      no: '8.',
      label: 'Alamat Peserta Didik',
      value: meta.alamatPesertaDidik,
      multiline: true,
    },
    {
      no: '9.',
      label: 'Nomor Telepon Rumah',
      value: meta.telpPesertaDidik,
    },
    {
      no: '10.',
      label: 'Sekolah Asal',
      value: meta.sekolahAsal,
    },
    {
      no: '11.',
      label: 'Diterima di sekolah ini',
      value: '',
    },
    {
      no: '12.',
      label: 'Di kelas',
      value: meta.diterimaDiKelas,
    },
    {
      label: 'Pada tanggal',
      value: meta.diterimaPadaTanggal,
    },
    {
      no: '13.',
      label: 'Nama Orang Tua',
      hideColon: true,
    },
    {
      label: 'a. Ayah',
      value: (meta.namaAyah || '').toUpperCase(),
      subIndent: true,
    },
    {
      label: 'b. Ibu',
      value: (meta.namaIbu || '').toUpperCase(),
      subIndent: true,
    },
    {
      no: '14.',
      label: 'Alamat Orang Tua',
      value: meta.alamatOrangTua,
      multiline: true,
    },
    {
      label: 'Nomor Telepon Rumah',
      value: meta.telpOrangTua,
    },
    {
      no: '15.',
      label: 'Pekerjaan Orang Tua :',
      colonInLabel: true,
      hideColon: true,
    },
    {
      label: 'a. Ayah',
      value: meta.pekerjaanAyah,
      subIndent: true,
    },
    {
      label: 'b. Ibu',
      value: meta.pekerjaanIbu,
      subIndent: true,
    },
    {
      no: '16.',
      label: 'Nama Wali Siswa',
      value: (meta.namaWali || '').toUpperCase(),
    },
    {
      no: '17.',
      label: 'Alamat Wali Peserta Didik',
      value: meta.alamatWali,
      multiline: true,
      extraBottomSpace: true,
    },
    {
      label: 'Nomor Telepon Rumah',
      value: meta.telpWali,
    },
    {
      no: '18.',
      label: 'Pekerjaan Wali Peserta Didik',
      value: meta.pekerjaanWali,
    },
  ];

  const ksQrPayload = `IDENTITAS PESERTA DIDIK|${meta.namaLengkap}|${meta.nis}/${meta.nisn}|${school.namaSekolah}|KEPALA SEKOLAH:${effectiveKepalaNama}|NIP:${effectiveKepalaNip}`;

  return (
    <article
      className="report-sheet bg-white text-black mx-auto shadow-md border border-slate-300 print:shadow-none print:border-none box-border"
      style={{
        width: sheetWidth,
        minHeight: sheetMinHeight,
        padding: '16mm 18mm 16mm 18mm',
        fontFamily: 'Arial, Helvetica, sans-serif',
        fontSize: `${fontSize}pt`,
        lineHeight: 1.45,
        color: '#000000',
      }}
    >
      {/* Official Centered Heading */}
      <h1
        className="text-center font-bold uppercase tracking-wide"
        style={{
          fontSize: `${fontSize + 2.5}pt`,
          marginBottom: '10mm',
          letterSpacing: '0.02em',
        }}
      >
        IDENTITAS PESERTA DIDIK
      </h1>

      {/* Numbered Identity Table (1 - 18) */}
      <table className="w-full border-collapse" style={{ fontSize: `${fontSize}pt` }}>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`${row.no ?? 'sub'}-${row.label}-${idx}`} className="align-top">
              <td
                style={{
                  width: '10mm',
                  paddingTop: '1.35mm',
                  paddingBottom: row.extraBottomSpace ? '7mm' : '1.35mm',
                  whiteSpace: 'nowrap',
                }}
              >
                {row.no ?? ''}
              </td>
              <td
                style={{
                  width: '62mm',
                  paddingTop: '1.35mm',
                  paddingBottom: row.extraBottomSpace ? '7mm' : '1.35mm',
                  paddingLeft: row.subIndent ? '1.5mm' : '0mm',
                  whiteSpace: 'nowrap',
                }}
              >
                {row.label}
              </td>
              <td
                className="text-center"
                style={{
                  width: '5mm',
                  paddingTop: '1.35mm',
                  paddingBottom: row.extraBottomSpace ? '7mm' : '1.35mm',
                }}
              >
                {row.hideColon ? '' : ':'}
              </td>
              <td
                style={{
                  paddingTop: '1.35mm',
                  paddingBottom: row.extraBottomSpace ? '7mm' : '1.35mm',
                  whiteSpace: row.multiline ? 'pre-wrap' : 'normal',
                  wordBreak: 'break-word',
                }}
              >
                {row.value || ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Bottom 3x4 Photo & Kepala Sekolah Signature Section */}
      <div
        className="flex items-start justify-end gap-12"
        style={{
          marginTop: '14mm',
          paddingRight: '8mm',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        }}
      >
        {/* Pas Foto 3x4 cm */}
        <div
          style={{
            width: '30mm',
            height: '40mm',
            border: meta.fotoDataUrl
              ? '0.35mm solid #334155'
              : showPhotoFrame
                ? '0.35mm solid #000000'
                : 'none',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {meta.fotoDataUrl ? (
            <img
              src={meta.fotoDataUrl}
              alt={`Pas foto ${meta.namaLengkap || 'peserta didik'}`}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
              }}
            />
          ) : showPhotoFrame ? (
            <span
              className="text-center leading-tight"
              style={{ fontSize: '9pt', color: '#475569' }}
            >
              Foto
              <br />
              3 × 4
            </span>
          ) : null}
        </div>

        {/* Kepala Sekolah Signature Block */}
        <div style={{ minWidth: '58mm', fontSize: `${Math.max(9.5, fontSize - 0.5)}pt` }}>
          <p>{effectiveKotaTanggal}</p>
          <p>Kepala Sekolah</p>

          <div
            style={{
              height: showQrSignatures ? '24mm' : '22mm',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {showQrSignatures && (
              <QrCodeSvg value={ksQrPayload} size={62} label={`QR ${effectiveKepalaNama}`} />
            )}
          </div>

          <p className="font-bold underline" style={{ lineHeight: 1.3 }}>
            {effectiveKepalaNama}
          </p>
          <p style={{ lineHeight: 1.3 }}>NIP {effectiveKepalaNip}</p>
        </div>
      </div>
    </article>
  );
}
