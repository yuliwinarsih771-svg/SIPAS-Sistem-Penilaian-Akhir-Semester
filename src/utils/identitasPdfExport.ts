import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { SchoolConfig } from '../types/sas';
import { IdentitasSiswaMeta, formatNisNisnCombined } from './identitasSiswaMeta';

export interface ExportIdentitasPdfOptions {
  meta: IdentitasSiswaMeta;
  school: SchoolConfig;
  paperSize?: 'A4' | 'F4';
  fontSize?: number;
  showPhotoFrame?: boolean;
  showQrSignatures?: boolean;
  fileName?: string;
}

interface PdfRow {
  no?: string;
  label: string;
  value?: string;
  hideColon?: boolean;
  subIndent?: boolean;
  extraBottomSpace?: number;
}

function sanitizeFilePart(raw: string): string {
  return (
    raw
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Siswa'
  );
}

export async function exportIdentitasSiswaPdf({
  meta,
  school,
  paperSize = 'A4',
  fontSize = 11,
  showPhotoFrame = true,
  showQrSignatures = false,
  fileName,
}: ExportIdentitasPdfOptions): Promise<void> {
  const format: [number, number] = paperSize === 'F4' ? [215, 330] : [210, 297];
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format });

  const pageWidth = format[0];
  const marginLeft = 18;
  const marginRight = 18;
  const colNoX = marginLeft;
  const colLabelX = marginLeft + 10;
  const colColonX = colLabelX + 61;
  const colValueX = colColonX + 4;
  const valueMaxWidth = pageWidth - marginRight - colValueX;

  const effectiveKotaTanggal = meta.kotaTanggal.trim() || school.kotaTanggal || '';
  const effectiveKepalaNama = school.kepalaSekolahNama || '-';
  const effectiveKepalaNip = school.kepalaSekolahNip || '-';

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontSize + 2.5);
  doc.text('IDENTITAS PESERTA DIDIK', pageWidth / 2, 23, { align: 'center' });

  const rows: PdfRow[] = [
    { no: '1.', label: 'Nama Lengkap Peserta Didik', value: (meta.namaLengkap || '').toUpperCase() },
    { no: '2.', label: 'Nomor Induk/NISN', value: formatNisNisnCombined(meta.nis, meta.nisn) },
    { no: '3.', label: 'Tempat ,Tanggal Lahir', value: meta.tempatTanggalLahir },
    { no: '4.', label: 'Jenis Kelamin', value: meta.jenisKelamin },
    { no: '5.', label: 'Agama', value: meta.agama },
    { no: '6.', label: 'Status dalam Keluarga', value: meta.statusDalamKeluarga },
    { no: '7.', label: 'Anak ke', value: meta.anakKe },
    { no: '8.', label: 'Alamat Peserta Didik', value: meta.alamatPesertaDidik },
    { no: '9.', label: 'Nomor Telepon Rumah', value: meta.telpPesertaDidik },
    { no: '10.', label: 'Sekolah Asal', value: meta.sekolahAsal },
    { no: '11.', label: 'Diterima di sekolah ini', value: '' },
    { no: '12.', label: 'Di kelas', value: meta.diterimaDiKelas },
    { label: 'Pada tanggal', value: meta.diterimaPadaTanggal },
    { no: '13.', label: 'Nama Orang Tua', hideColon: true },
    { label: 'a. Ayah', value: (meta.namaAyah || '').toUpperCase(), subIndent: true },
    { label: 'b. Ibu', value: (meta.namaIbu || '').toUpperCase(), subIndent: true },
    { no: '14.', label: 'Alamat Orang Tua', value: meta.alamatOrangTua },
    { label: 'Nomor Telepon Rumah', value: meta.telpOrangTua },
    { no: '15.', label: 'Pekerjaan Orang Tua :', hideColon: true },
    { label: 'a. Ayah', value: meta.pekerjaanAyah, subIndent: true },
    { label: 'b. Ibu', value: meta.pekerjaanIbu, subIndent: true },
    { no: '16.', label: 'Nama Wali Siswa', value: (meta.namaWali || '').toUpperCase() },
    {
      no: '17.',
      label: 'Alamat Wali Peserta Didik',
      value: meta.alamatWali,
      extraBottomSpace: 5.5,
    },
    { label: 'Nomor Telepon Rumah', value: meta.telpWali },
    { no: '18.', label: 'Pekerjaan Wali Peserta Didik', value: meta.pekerjaanWali },
  ];

  const baseLineHeight = Math.max(5.5, fontSize * 0.61);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(fontSize);

  let y = 37;
  for (const row of rows) {
    if (row.no) {
      doc.text(row.no, colNoX, y);
    }
    doc.text(row.label, colLabelX + (row.subIndent ? 1.5 : 0), y);
    if (!row.hideColon) {
      doc.text(':', colColonX, y);
    }

    const val = (row.value ?? '').trim();
    let rowUsedHeight = baseLineHeight;
    if (val) {
      const wrapped = doc.splitTextToSize(val, valueMaxWidth) as string[];
      doc.text(wrapped, colValueX, y);
      if (wrapped.length > 1) {
        rowUsedHeight = wrapped.length * (fontSize * 0.44) + 2.4;
      }
    }

    y += rowUsedHeight + (row.extraBottomSpace ?? 0);
  }

  // Bottom Pas Foto 3x4 cm & Kepala Sekolah signature block
  const blockTopY = Math.max(y + 12, paperSize === 'F4' ? 236 : 214);
  const photoW = 30;
  const photoH = 40;
  const signBlockW = 62;
  const signX = pageWidth - marginRight - signBlockW - 6;
  const photoX = signX - photoW - 14;

  // Draw Pas Foto 3x4
  if (meta.fotoDataUrl && meta.fotoDataUrl.startsWith('data:image/')) {
    const imgType = meta.fotoDataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
    try {
      doc.addImage(meta.fotoDataUrl, imgType, photoX, blockTopY, photoW, photoH);
      doc.setDrawColor(60, 60, 60);
      doc.setLineWidth(0.3);
      doc.rect(photoX, blockTopY, photoW, photoH);
    } catch {
      if (showPhotoFrame) {
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.3);
        doc.rect(photoX, blockTopY, photoW, photoH);
      }
    }
  } else if (showPhotoFrame) {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(photoX, blockTopY, photoW, photoH);
    doc.setFontSize(8.5);
    doc.setTextColor(90, 90, 90);
    doc.text('Foto\n3 × 4', photoX + photoW / 2, blockTopY + photoH / 2 - 1, {
      align: 'center',
    });
    doc.setTextColor(0, 0, 0);
  }

  // Draw Kepala Sekolah signature block
  const sigFontSize = Math.max(9.5, fontSize - 0.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(sigFontSize);
  doc.text(effectiveKotaTanggal, signX, blockTopY + 3.5);
  doc.text('Kepala Sekolah', signX, blockTopY + 8.5);

  if (showQrSignatures) {
    const qrPayload = `IDENTITAS PESERTA DIDIK|${meta.namaLengkap}|${meta.nis}/${meta.nisn}|${school.namaSekolah}|KEPALA SEKOLAH:${effectiveKepalaNama}|NIP:${effectiveKepalaNip}`;
    try {
      const qrDataUrl = await QRCode.toDataURL(qrPayload, {
        width: 240,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
      doc.addImage(qrDataUrl, 'PNG', signX, blockTopY + 11, 20, 20);
    } catch {
      // Skip QR on failure
    }
  }

  const nameY = blockTopY + 36;
  doc.setFont('helvetica', 'bold');
  doc.text(effectiveKepalaNama, signX, nameY);
  const nameWidth = doc.getTextWidth(effectiveKepalaNama);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(signX, nameY + 0.8, signX + nameWidth, nameY + 0.8);

  doc.setFont('helvetica', 'normal');
  doc.text(`NIP ${effectiveKepalaNip}`, signX, nameY + 4.8);

  const safeName = sanitizeFilePart(meta.namaLengkap || 'Siswa');
  doc.save(fileName || `Identitas_Peserta_Didik_${safeName}.pdf`);
}
