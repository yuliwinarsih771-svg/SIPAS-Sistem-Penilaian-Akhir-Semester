import { jsPDF } from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import QRCode from 'qrcode';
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
} from './k13ReportMeta';

export interface ExportK13PdfOptions {
  student: Student;
  school: SchoolConfig;
  meta: K13ReportMeta;
  paperSize?: 'A4' | 'F4';
  startPageNumber?: number;
  showQrSignatures?: boolean;
  showParentSignLine?: boolean;
  showWaliName?: boolean;
  fileName?: string;
}

function drawK13Header(
  doc: jsPDF,
  student: Student,
  school: SchoolConfig,
  marginX: number,
  topY: number,
  pageWidth: number
): number {
  const effectiveSchoolName = (student.namaSekolah || school.namaSekolah || '-').toUpperCase();
  const effectiveAddress = (student.alamatSekolah || school.alamatSekolah || '-').toUpperCase();
  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSemester = formatSemesterK13Label(student.semester || school.semester);
  const effectiveTahun = student.tahunPelajaran || school.tahunPelajaran || '-';

  const leftRows: Array<[string, string]> = [
    ['Nama Sekolah', effectiveSchoolName],
    ['Alamat', effectiveAddress],
    ['Nama', (student.name || '-').toUpperCase()],
    ['Nomor Induk/NISN', `${student.nis || '-'} / ${student.nisn || '-'}`],
  ];
  const rightRows: Array<[string, string]> = [
    ['Kelas', effectiveKelas],
    ['Semester', effectiveSemester],
    ['Tahun Pelajaran', effectiveTahun],
  ];

  const rightX = marginX + (pageWidth - marginX * 2) * 0.62;
  const lineH = 4.6;
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);

  let y = topY;
  leftRows.forEach(([label, val]) => {
    doc.setFont('helvetica', 'normal');
    doc.text(label, marginX, y);
    doc.text(':', marginX + 33, y);
    doc.setFont('helvetica', 'bold');
    doc.text(val, marginX + 36, y, { maxWidth: rightX - (marginX + 40) });
    y += lineH;
  });

  let ry = topY;
  rightRows.forEach(([label, val]) => {
    doc.setFont('helvetica', 'normal');
    doc.text(label, rightX, ry);
    doc.text(':', rightX + 27, ry);
    doc.setFont('helvetica', 'bold');
    doc.text(val, rightX + 30, ry);
    ry += lineH;
  });

  const lineY = Math.max(y, ry) - 0.8;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(marginX, lineY, pageWidth - marginX, lineY);

  return lineY + 5.5;
}

function drawK13Footer(
  doc: jsPDF,
  student: Student,
  school: SchoolConfig,
  pageNumber: number,
  marginX: number,
  pageWidth: number,
  pageHeight: number
) {
  const yLine = pageHeight - 13;
  doc.setDrawColor(80, 80, 80);
  doc.setLineWidth(0.25);
  doc.line(marginX, yLine, pageWidth - marginX, yLine);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const leftText = `${student.kelas || school.kelas || '-'}  |  ${(student.name || '-').toUpperCase()}  |  ${student.nis || '-'}`;
  const rightText = `eRapor SMA  |  Hal : ${pageNumber}`;
  doc.text(leftText, marginX, yLine + 4.2);
  doc.text(rightText, pageWidth - marginX, yLine + 4.2, { align: 'right' });
}

export async function exportK13VectorPdf({
  student,
  school,
  meta,
  paperSize = 'A4',
  startPageNumber = 3,
  showQrSignatures = false,
  showParentSignLine = true,
  showWaliName = true,
  fileName,
}: ExportK13PdfOptions): Promise<number> {
  const pageWidth = paperSize === 'F4' ? 215 : 210;
  const pageHeight = paperSize === 'F4' ? 330 : 297;
  const marginX = 14;
  const contentW = pageWidth - marginX * 2;
  const intervals = computeK13Intervals(meta.kkm, meta.cMin, meta.intervalStep);
  const effectiveKotaTanggal = meta.kotaTanggal?.trim() || school.kotaTanggal || '-';

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, pageHeight],
    compress: true,
  });

  let waliQrDataUrl = '';
  let ksQrDataUrl = '';
  if (showQrSignatures) {
    waliQrDataUrl = await QRCode.toDataURL(
      `VALIDASI eRAPOR K13|WALI KELAS|${school.waliKelasNama}|NIP:${school.waliKelasNip}|${student.name}|${student.nis}`,
      { width: 120, margin: 1 }
    );
    ksQrDataUrl = await QRCode.toDataURL(
      `VALIDASI eRAPOR K13|KEPALA SEKOLAH|${school.kepalaSekolahNama}|NIP:${school.kepalaSekolahNip}|${school.namaSekolah}`,
      { width: 120, margin: 1 }
    );
  }

  // ===== PAGE 3: C. KETERAMPILAN =====
  let cursorY = drawK13Header(doc, student, school, marginX, 14, pageWidth);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('C. KETERAMPILAN', marginX, cursorY);
  cursorY += 4.6;
  doc.setFontSize(9.2);
  doc.text(`Kriteria Ketuntasan Minimal = ${intervals.kkm}`, marginX, cursorY);
  cursorY += 2.5;

  const skillBody: RowInput[] = [];
  (['A', 'B', 'C'] as K13GroupKey[]).forEach((group) => {
    const items = meta.skills.filter((s) => s.group === group);
    if (items.length === 0) return;
    skillBody.push([
      {
        content: K13_GROUP_LABELS[group],
        colSpan: 5,
        styles: { fontStyle: 'bold', fillColor: [255, 255, 255], halign: 'left' },
      },
    ]);
    items.forEach((item, idx) => {
      const displayPred = item.predicate?.trim() || getK13Predicate(item.score, intervals);
      skillBody.push([
        { content: String(idx + 1), styles: { halign: 'center' } },
        { content: item.name || '-', styles: { fontStyle: 'normal' } },
        { content: formatK13Score(item.score), styles: { halign: 'center' } },
        { content: displayPred, styles: { halign: 'center' } },
        { content: item.description || '', styles: { fontSize: 7.8 } },
      ]);
    });
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    head: [
      [
        { content: 'No', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'Mata Pelajaran', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'Keterampilan', colSpan: 3, styles: { halign: 'center' } },
      ],
      [
        { content: 'Nilai', styles: { halign: 'center' } },
        { content: 'Predikat', styles: { halign: 'center' } },
        { content: 'Deskripsi', styles: { halign: 'center' } },
      ],
    ],
    body: skillBody,
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.8,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
    },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 46 },
      2: { cellWidth: 13 },
      3: { cellWidth: 16 },
      4: { cellWidth: contentW - 85 },
    },
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Tabel interval predikat berdasarkan KKM', marginX, cursorY);
  cursorY += 2;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    head: [
      [
        { content: 'KKM', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'Predikat', colSpan: 4, styles: { halign: 'center' } },
      ],
      [
        { content: 'D', styles: { halign: 'center' } },
        { content: 'C', styles: { halign: 'center' } },
        { content: 'B', styles: { halign: 'center' } },
        { content: 'A', styles: { halign: 'center' } },
      ],
    ],
    body: [
      [
        { content: String(intervals.kkm), styles: { halign: 'center', fontStyle: 'bold' } },
        { content: `Nilai < ${intervals.cMin}`, styles: { halign: 'center' } },
        { content: `${intervals.cMin} <= Nilai < ${intervals.bMin}`, styles: { halign: 'center' } },
        { content: `${intervals.bMin} <= Nilai < ${intervals.aMin}`, styles: { halign: 'center' } },
        { content: `Nilai >= ${intervals.aMin}`, styles: { halign: 'center' } },
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.8,
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
    },
    columnStyles: {
      0: { cellWidth: 28 },
    },
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 9;
  const sigRightX = marginX + contentW * 0.62;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(effectiveKotaTanggal, sigRightX, cursorY);
  doc.text('Wali Kelas,', sigRightX, cursorY + 4.5);
  if (showQrSignatures && waliQrDataUrl) {
    doc.addImage(waliQrDataUrl, 'PNG', sigRightX, cursorY + 6, 15, 15);
  }
  const waliNameY = cursorY + 23;
  if (showWaliName) {
    const waliName = school.waliKelasNama || '-';
    doc.setFont('helvetica', 'bold');
    doc.text(waliName, sigRightX, waliNameY);
    const nw = doc.getTextWidth(waliName);
    doc.setLineWidth(0.25);
    doc.line(sigRightX, waliNameY + 0.6, sigRightX + nw, waliNameY + 0.6);
    doc.setFont('helvetica', 'normal');
    doc.text(`NIP. ${school.waliKelasNip || '-'}`, sigRightX, waliNameY + 4.5);
  } else {
    doc.text('........................................', sigRightX, waliNameY);
    doc.text('NIP. ...................................', sigRightX, waliNameY + 4.5);
  }

  const page3No = Math.max(1, Math.floor(startPageNumber));
  drawK13Footer(doc, student, school, page3No, marginX, pageWidth, pageHeight);

  // ===== PAGE 4: D - H & SIGNATURES =====
  doc.addPage([pageWidth, pageHeight], 'portrait');
  cursorY = drawK13Header(doc, student, school, marginX, 14, pageWidth);

  // D. Ekstrakurikuler
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('D. EKSTRAKURIKULER', marginX, cursorY);
  cursorY += 2.2;
  const ekskulBody: RowInput[] = Array.from({ length: Math.max(2, meta.ekskul.length) }, (_, i) => {
    const e = meta.ekskul[i];
    return [
      { content: String(i + 1), styles: { halign: 'center' } },
      e?.name ?? '',
      { content: e?.predicate ?? '', styles: { halign: 'center' } },
      e?.description ?? '',
    ];
  });
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    head: [['No', 'Kegiatan Ekstrakurikuler', 'Predikat', 'Keterangan']],
    body: ekskulBody,
    styles: {
      font: 'helvetica',
      fontSize: 8.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 2,
      minCellHeight: 8,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
    },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 48 },
      2: { cellWidth: 26 },
      3: { cellWidth: contentW - 84 },
    },
  });
  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 7;

  // E. Prestasi
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('E. PRESTASI', marginX, cursorY);
  cursorY += 2.2;
  const prestasiBody: RowInput[] = Array.from({ length: Math.max(2, meta.prestasi.length) }, (_, i) => {
    const p = meta.prestasi[i];
    return [
      { content: String(i + 1), styles: { halign: 'center' } },
      p?.jenis ?? '',
      p?.description ?? '',
    ];
  });
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    head: [['No', 'Jenis Prestasi', 'Keterangan']],
    body: prestasiBody,
    styles: {
      font: 'helvetica',
      fontSize: 8.8,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 2,
      minCellHeight: 8,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
    },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 48 },
      2: { cellWidth: contentW - 58 },
    },
  });
  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 7;

  // F. Ketidakhadiran
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('F. KETIDAKHADIRAN', marginX, cursorY);
  cursorY += 2.2;
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX + contentW - 76 },
    theme: 'plain',
    body: [
      ['Sakit', ':', { content: String(meta.sakit), styles: { halign: 'right' } }, 'hari'],
      ['Izin', ':', { content: String(meta.izin), styles: { halign: 'right' } }, 'hari'],
      [
        'Tanpa Keterangan',
        ':',
        { content: String(meta.tanpaKeterangan), styles: { halign: 'right' } },
        'hari',
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 9,
      textColor: [0, 0, 0],
      cellPadding: { top: 1.6, bottom: 1.6, left: 2.5, right: 2.5 },
    },
    columnStyles: {
      0: { cellWidth: 42 },
      1: { cellWidth: 4 },
      2: { cellWidth: 12 },
      3: { cellWidth: 18 },
    },
    didDrawCell: (data) => {
      if (data.row.index < 2) {
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.2);
        doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
      }
    },
  });
  const attEnd = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.22);
  doc.rect(marginX, cursorY, 76, attEnd - cursorY);
  cursorY = attEnd + 7;

  // G. Catatan Wali Kelas
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('G. CATATAN WALI KELAS', marginX, cursorY);
  cursorY += 2.2;
  const noteLines = doc.splitTextToSize(meta.catatanWali || '', contentW - 6);
  const noteBoxH = Math.max(19, noteLines.length * 4.5 + 6);
  doc.setLineWidth(0.22);
  doc.rect(marginX, cursorY, contentW, noteBoxH);
  if (meta.catatanWali?.trim()) {
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(9.2);
    doc.text(noteLines, marginX + 3, cursorY + 5.5);
  }
  cursorY += noteBoxH + 7;

  // H. Tanggapan Orang Tua/Wali
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('H. TANGGAPAN ORANG TUA/WALI', marginX, cursorY);
  cursorY += 2.2;
  const tanggapanLines = doc.splitTextToSize(meta.tanggapanOrangTua || '', contentW - 6);
  const tanggapanBoxH = Math.max(19, tanggapanLines.length * 4.5 + 6);
  doc.rect(marginX, cursorY, contentW, tanggapanBoxH);
  if (meta.tanggapanOrangTua?.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.text(tanggapanLines, marginX + 3, cursorY + 5.5);
  }
  cursorY += tanggapanBoxH;

  // Keterangan Kenaikan Kelas (Khusus Semester 2)
  if (isK13SemesterDua(student.semester || school.semester)) {
    cursorY += 4.5;
    const kenaikanText = (
      meta.kenaikanKelas?.trim() || getDefaultK13KenaikanKelas(student.kelas || school.kelas)
    ).toUpperCase();
    const boxH = 8.5;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.22);
    doc.rect(marginX, cursorY, contentW, boxH);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.3);
    const labelText = 'Keterangan Kenaikan Kelas :';
    doc.text(labelText, marginX + 5, cursorY + 5.6);
    const labelW = doc.getTextWidth(labelText);
    doc.text(kenaikanText, marginX + 5 + labelW + 5, cursorY + 5.6);
    cursorY += boxH + 8;
  } else {
    cursorY += 10;
  }

  // Signatures block
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Mengetahui', marginX, cursorY);
  doc.text('Orang Tua/Wali,', marginX, cursorY + 4.5);
  if (showParentSignLine) {
    doc.text('.................................', marginX, cursorY + 23);
  }

  doc.text(effectiveKotaTanggal, sigRightX, cursorY);
  doc.text('Wali Kelas,', sigRightX, cursorY + 4.5);
  if (showQrSignatures && waliQrDataUrl) {
    doc.addImage(waliQrDataUrl, 'PNG', sigRightX, cursorY + 6, 15, 15);
  }
  const p4WaliY = cursorY + 23;
  if (showWaliName) {
    const waliName = school.waliKelasNama || '-';
    doc.setFont('helvetica', 'bold');
    doc.text(waliName, sigRightX, p4WaliY);
    const nw = doc.getTextWidth(waliName);
    doc.line(sigRightX, p4WaliY + 0.6, sigRightX + nw, p4WaliY + 0.6);
    doc.setFont('helvetica', 'normal');
    doc.text(`NIP. ${school.waliKelasNip || '-'}`, sigRightX, p4WaliY + 4.5);
  } else {
    doc.text('........................................', sigRightX, p4WaliY);
    doc.text('NIP. ...................................', sigRightX, p4WaliY + 4.5);
  }

  // Kepala Sekolah center
  const ksCenterX = pageWidth / 2;
  const ksTopY = cursorY + 34;
  doc.setFont('helvetica', 'normal');
  doc.text('Mengetahui', ksCenterX, ksTopY, { align: 'center' });
  doc.text('Kepala Sekolah', ksCenterX, ksTopY + 4.5, { align: 'center' });
  if (showQrSignatures && ksQrDataUrl) {
    doc.addImage(ksQrDataUrl, 'PNG', ksCenterX - 7.5, ksTopY + 6, 15, 15);
  }
  const ksNameY = ksTopY + 23;
  const ksName = school.kepalaSekolahNama || '-';
  doc.setFont('helvetica', 'bold');
  doc.text(ksName, ksCenterX, ksNameY, { align: 'center' });
  const ksw = doc.getTextWidth(ksName);
  doc.line(ksCenterX - ksw / 2, ksNameY + 0.6, ksCenterX + ksw / 2, ksNameY + 0.6);
  doc.setFont('helvetica', 'normal');
  doc.text(`NIP. ${school.kepalaSekolahNip || '-'}`, ksCenterX, ksNameY + 4.5, { align: 'center' });

  drawK13Footer(doc, student, school, page3No + 1, marginX, pageWidth, pageHeight);

  const safeFileName =
    fileName ||
    `eRapor_K13_${(student.name || 'Siswa').replace(/[^a-zA-Z0-9_-]+/g, '_')}_${(student.kelas || '').replace(/[^a-zA-Z0-9_-]+/g, '')}.pdf`;
  doc.save(safeFileName);
  return 2;
}
