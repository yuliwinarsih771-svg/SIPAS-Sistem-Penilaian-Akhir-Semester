import { jsPDF } from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import QRCode from 'qrcode';
import {
  PrintOptions,
  SchoolConfig,
  Student,
  Subject,
  WaliKelasAccount,
} from '../types/sas';
import { resolveWaliAccountForClass } from './semesterFilter';
import {
  DEFAULT_REPORT_FONT_SIZE,
  getIpaComponentSubjects,
  getIpsComponentSubjects,
  isIpaCombinedSubject,
  isIpsCombinedSubject,
  isPilihanSubject,
  normalizeReportFontSize,
  PILIHAN_SUBJECT_GROUP,
  WAJIB_SUBJECT_GROUP,
} from '../constants/defaultData';
import {
  calculateStudentOverallWithKkm,
  calculateSubjectAverage,
  formatFinalScore,
  formatScore,
  formatSumatifDetails,
  getFinalSubjectScore,
  groupSubjects,
  resolveCompetencyNote,
} from './calculations';
import {
  getDefaultKenaikanKelas,
  isSemesterSatu,
  loadKelasXReportMeta,
} from './kelasXReportMeta';
import { KsSignaturePosition, PrintLayoutSettings } from './printLayoutSettings';

interface JsPdfWithAutoTable extends jsPDF {
  lastAutoTable?: {
    finalY: number;
  };
}

interface NumberedSubjectRow {
  subject: Subject;
  groupTitle: string;
  showGroupHeader: boolean;
  no: number;
}

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const finalY = (doc as JsPdfWithAutoTable).lastAutoTable?.finalY;
  return typeof finalY === 'number' ? finalY : fallbackY;
}

function drawVectorQrCode(doc: jsPDF, payload: string, x: number, y: number, sizeMm: number) {
  try {
    const qr = QRCode.create(payload || 'VERIFIED', { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    if (count <= 0) return;
    const cell = sizeMm / count;
    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, sizeMm, sizeMm, 'F');
    doc.setFillColor(0, 0, 0);
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          doc.rect(x + c * cell, y + r * cell, cell + 0.02, cell + 0.02, 'F');
        }
      }
    }
  } catch {
    // Skip QR draw if payload generation fails
  }
}

function drawSheetFooter(
  doc: jsPDF,
  pageWidth: number,
  pageHeight: number,
  marginX: number,
  kelas: string,
  studentName: string,
  nis: string,
  pageNumber: number,
  fontScale = 1
) {
  const footerY = pageHeight - 9.5;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  doc.line(marginX, footerY - 3.6, pageWidth - marginX, footerY - 3.6);
  doc.setFont('courier', 'bolditalic');
  doc.setFontSize(8.2 * fontScale);
  doc.setTextColor(0, 0, 0);
  doc.text(`${kelas}  |  ${studentName.toUpperCase()}  |  ${nis || '-'}`, marginX, footerY);
  doc.text(`Halaman   : ${pageNumber}`, pageWidth - marginX, footerY, { align: 'right' });
}

function drawIdentityHeader(
  doc: jsPDF,
  student: Student,
  school: SchoolConfig,
  marginX: number,
  contentWidth: number,
  startY: number,
  variant: 'final' | 'sumatif',
  fontScale = 1
): number {
  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSchoolName = (student.namaSekolah || school.namaSekolah || '-').toUpperCase();
  const effectiveAddress = (student.alamatSekolah || school.alamatSekolah || '-').toUpperCase();
  const effectiveFase = student.fase || school.fase || '-';
  const effectiveSemester = student.semester || school.semester || '-';
  const effectiveTahun = student.tahunPelajaran || school.tahunPelajaran || '-';

  const leftRows: Array<[string, string]> = [
    [variant === 'final' ? 'Nama Murid' : 'Nama', (student.name || '-').toUpperCase()],
    ['NIS/NISN', `${student.nis || '-'} / ${student.nisn || '-'}`],
    [variant === 'final' ? 'Sekolah' : 'Nama Sekolah', effectiveSchoolName],
    ['Alamat', effectiveAddress],
  ];

  const rightRows: Array<[string, string]> = [
    ['Kelas', effectiveKelas],
    ['Fase', effectiveFase],
    ['Semester', effectiveSemester],
    [variant === 'final' ? 'Tahun Ajaran' : 'Tahun Pelajaran', effectiveTahun],
  ];

  const leftColX = marginX;
  const leftColonX = marginX + 23;
  const leftValX = marginX + 26;
  const leftMaxWidth = contentWidth * 0.63 - 28;

  const rightColX = marginX + contentWidth * 0.65;
  const rightColonX = rightColX + 23;
  const rightValX = rightColX + 26;
  const rightMaxWidth = contentWidth * 0.35 - 26;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8 * fontScale);
  doc.setTextColor(0, 0, 0);

  let leftY = startY;
  const lineStep = 4.1 * Math.max(0.92, fontScale);

  for (const [label, val] of leftRows) {
    doc.text(label, leftColX, leftY);
    doc.text(':', leftColonX, leftY);
    const wrapped = doc.splitTextToSize(val || '-', Math.max(40, leftMaxWidth)) as string[];
    doc.text(wrapped, leftValX, leftY, { lineHeightFactor: 1.2 });
    leftY += Math.max(1, wrapped.length) * lineStep;
  }

  let rightY = startY;
  for (const [label, val] of rightRows) {
    doc.text(label, rightColX, rightY);
    doc.text(':', rightColonX, rightY);
    const wrapped = doc.splitTextToSize(val || '-', Math.max(25, rightMaxWidth)) as string[];
    doc.text(wrapped, rightValX, rightY, { lineHeightFactor: 1.2 });
    rightY += Math.max(1, wrapped.length) * lineStep;
  }

  return Math.max(leftY, rightY);
}

function buildFinalSubjectTableRows(
  rows: NumberedSubjectRow[],
  student: Student,
  kkmDefault: number,
  averageRow?: {
    show: boolean;
    finalAvg: number | null;
    finalCount: number;
  },
  spaciousRows = false
): RowInput[] {
  const body: RowInput[] = [];
  const dataRowStyles = spaciousRows
    ? {
        minCellHeight: 14.5,
        cellPadding: { top: 2.0, right: 2.4, bottom: 2.0, left: 2.4 },
      }
    : undefined;

  for (const row of rows) {
    if (row.showGroupHeader) {
      body.push([
        {
          content: row.groupTitle,
          colSpan: 4,
          styles: {
            fontStyle: 'bold',
            halign: 'left',
            fillColor: [255, 255, 255],
            textColor: [0, 0, 0],
            cellPadding: { top: 1.6, right: 2.2, bottom: 1.6, left: 2.2 },
          },
        },
      ]);
    }

    const finalScore = getFinalSubjectScore(student, row.subject.id);
    const competency =
      resolveCompetencyNote(
        row.subject.name,
        student.competencyNotes?.[row.subject.id],
        finalScore,
        kkmDefault
      ) || '-';

    body.push([
      {
        content: String(row.no),
        styles: { halign: 'center', valign: 'middle', ...dataRowStyles },
      },
      {
        content: row.subject.name,
        styles: { halign: 'left', valign: 'middle', ...dataRowStyles },
      },
      {
        content: formatFinalScore(finalScore),
        styles: { halign: 'center', valign: 'middle', ...dataRowStyles },
      },
      {
        content: competency,
        styles: { halign: 'left', valign: 'middle', ...dataRowStyles },
      },
    ]);
  }

  return body;
}

function drawSubjectScoreTable(
  doc: jsPDF,
  rows: NumberedSubjectRow[],
  student: Student,
  kkmDefault: number,
  startY: number,
  marginX: number,
  contentWidth: number,
  averageRow?: {
    show: boolean;
    finalAvg: number | null;
    finalCount: number;
  },
  onPageOverflow?: (internalPageNo: number) => void,
  spaciousRows = false,
  fontScale = 1
): number {
  const noW = 8.5;
  const mapelW = 39;
  const nilaiW = Math.max(20, 20 * fontScale);
  const compW = contentWidth - noW - mapelW - nilaiW;

  const body = buildFinalSubjectTableRows(rows, student, kkmDefault, averageRow, spaciousRows);

  autoTable(doc, {
    startY,
    margin: { left: marginX, right: marginX, top: 12, bottom: 16 },
    tableWidth: contentWidth,
    theme: 'grid',
    head: [
      [
        { content: 'No', styles: { halign: 'center' } },
        { content: 'Mata Pelajaran', styles: { halign: 'center' } },
        { content: 'Nilai Akhir', styles: { halign: 'center' } },
        { content: 'Capaian Kompetensi', styles: { halign: 'center' } },
      ],
    ],
    body,
    styles: {
      font: 'helvetica',
      fontSize: 8.2 * fontScale,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.24,
      fillColor: [255, 255, 255],
      cellPadding: { top: 1.5, right: 2.2, bottom: 1.5, left: 2.2 },
      overflow: 'linebreak',
    },
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.4 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.24,
      cellPadding: { top: 1.8, right: 1.6, bottom: 1.8, left: 1.6 },
    },
    columnStyles: {
      0: { cellWidth: noW },
      1: { cellWidth: mapelW },
      2: { cellWidth: nilaiW },
      3: { cellWidth: compW },
    },
    rowPageBreak: 'avoid',
    didDrawPage: (data) => {
      if (data.pageNumber > 1 && onPageOverflow) {
        onPageOverflow(data.pageNumber);
      }
    },
  });

  return getLastTableY(doc, startY + 20);
}

function drawFinalReportForStudent(
  doc: jsPDF,
  student: Student,
  school: SchoolConfig,
  subjects: Subject[],
  printOptions: PrintOptions,
  startPageNumber: number,
  pageWidth: number,
  pageHeight: number,
  isFirstPageOfDoc: boolean,
  layoutSettings?: PrintLayoutSettings
) {
  const marginX = layoutSettings ? Math.max(8, Math.min(30, layoutSettings.marginLeftMm)) : 14;
  const contentWidth = pageWidth - marginX * 2;
  const ksPosition: KsSignaturePosition = layoutSettings?.ksSignaturePosition ?? 'center';
  const showWaliName = layoutSettings ? layoutSettings.showWaliName === 'show' : true;
  const fontScale = normalizeReportFontSize(printOptions.fontSize) / DEFAULT_REPORT_FONT_SIZE;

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
    const showGroupHeader =
      grouped.length > 1 || isChoiceGroup || grp.group.toLowerCase().includes('wajib');
    grp.items.forEach((subj, idx) => {
      flattenedRows.push({
        subject: subj,
        groupTitle: grp.group,
        showGroupHeader: showGroupHeader && idx === 0,
        no: isChoiceGroup ? ++choiceNo : ++generalRowNo,
      });
    });
  }

  const page1Limit = 8;
  const needsTwoAcademicPages = flattenedRows.length > page1Limit;
  const page1Rows = needsTwoAcademicPages ? flattenedRows.slice(0, page1Limit) : flattenedRows;
  const page2Rows = needsTwoAcademicPages ? flattenedRows.slice(page1Limit) : [];

  let currentPageNo = startPageNumber;

  // --- PAGE 1 ---
  if (!isFirstPageOfDoc) {
    doc.addPage([pageWidth, pageHeight], 'portrait');
  }

  let y = drawIdentityHeader(doc, student, school, marginX, contentWidth, 14, 'final', fontScale);
  y += 3.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11 * fontScale);
  doc.setTextColor(0, 0, 0);
  doc.text('LAPORAN HASIL BELAJAR', pageWidth / 2, y, { align: 'center' });
  y += 3.5;

  let page1Extra = 0;
  y = drawSubjectScoreTable(
    doc,
    page1Rows,
    student,
    school.kkmDefault,
    y,
    marginX,
    contentWidth,
    !needsTwoAcademicPages
      ? { show: printOptions.showOverallAverageRow, finalAvg, finalCount }
      : undefined,
    () => {
      page1Extra += 1;
      drawSheetFooter(
        doc,
        pageWidth,
        pageHeight,
        marginX,
        effectiveKelas,
        student.name,
        student.nis,
        currentPageNo + page1Extra,
        fontScale
      );
    },
    needsTwoAcademicPages,
    fontScale
  );
  // Draw footer for Page 1's starting page
  const page1FirstDocPage = doc.getNumberOfPages() - page1Extra;
  doc.setPage(page1FirstDocPage);
  drawSheetFooter(
    doc,
    pageWidth,
    pageHeight,
    marginX,
    effectiveKelas,
    student.name,
    student.nis,
    currentPageNo,
    fontScale
  );
  doc.setPage(doc.getNumberOfPages());

  if (!needsTwoAcademicPages) {
    if (y + 28 > pageHeight - 16) {
      currentPageNo += page1Extra + 1;
      doc.addPage([pageWidth, pageHeight], 'portrait');
      y =
        drawIdentityHeader(doc, student, school, marginX, contentWidth, 14, 'final', fontScale) +
        3;
    } else {
      currentPageNo += page1Extra;
      y += 4;
    }
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, top: 12, bottom: 16 },
      tableWidth: contentWidth,
      theme: 'grid',
      head: [[{ content: 'Kokurikuler', styles: { halign: 'center' } }]],
      body: [
        [
          {
            content: student.kokurikuler?.trim() || '-',
            styles: { halign: 'left', valign: 'top', minCellHeight: 18 },
          },
        ],
      ],
      styles: {
        font: 'helvetica',
        fontSize: 8.4 * fontScale,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.22,
        fillColor: [255, 255, 255],
        cellPadding: { top: 2.2, right: 2.6, bottom: 2.4, left: 2.6 },
      },
      headStyles: {
        font: 'helvetica',
        fontStyle: 'bold',
        fontSize: 8.5 * fontScale,
        textColor: [0, 0, 0],
        fillColor: [255, 255, 255],
        lineColor: [0, 0, 0],
        lineWidth: 0.22,
        cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
      },
    });
    drawSheetFooter(
      doc,
      pageWidth,
      pageHeight,
      marginX,
      effectiveKelas,
      student.name,
      student.nis,
      currentPageNo,
      fontScale
    );
  } else {
    currentPageNo += page1Extra + 1;

    // --- PAGE 2 ---
    doc.addPage([pageWidth, pageHeight], 'portrait');
    let y2 =
      drawIdentityHeader(doc, student, school, marginX, contentWidth, 14, 'final', fontScale) + 2;
    const page2StartDocNo = doc.getNumberOfPages();
    let page2Extra = 0;

    y2 = drawSubjectScoreTable(
      doc,
      page2Rows,
      student,
      school.kkmDefault,
      y2,
      marginX,
      contentWidth,
      { show: printOptions.showOverallAverageRow, finalAvg, finalCount },
      () => {
        page2Extra += 1;
        drawSheetFooter(
          doc,
          pageWidth,
          pageHeight,
          marginX,
          effectiveKelas,
          student.name,
          student.nis,
          currentPageNo + page2Extra,
          fontScale
        );
      },
      false,
      fontScale
    );

    doc.setPage(page2StartDocNo);
    drawSheetFooter(
      doc,
      pageWidth,
      pageHeight,
      marginX,
      effectiveKelas,
      student.name,
      student.nis,
      currentPageNo,
      fontScale
    );
    doc.setPage(doc.getNumberOfPages());

    currentPageNo += page2Extra;

    if (y2 + 28 > pageHeight - 16) {
      currentPageNo += 1;
      doc.addPage([pageWidth, pageHeight], 'portrait');
      y2 =
        drawIdentityHeader(doc, student, school, marginX, contentWidth, 14, 'final', fontScale) +
        2;
    } else {
      y2 += 4;
    }

    autoTable(doc, {
      startY: y2,
      margin: { left: marginX, right: marginX, top: 12, bottom: 16 },
      tableWidth: contentWidth,
      theme: 'grid',
      head: [[{ content: 'Kokurikuler', styles: { halign: 'center' } }]],
      body: [
        [
          {
            content: student.kokurikuler?.trim() || '-',
            styles: { halign: 'left', valign: 'top', minCellHeight: 18 },
          },
        ],
      ],
      styles: {
        font: 'helvetica',
        fontSize: 8.4 * fontScale,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.22,
        fillColor: [255, 255, 255],
        cellPadding: { top: 2.2, right: 2.6, bottom: 2.4, left: 2.6 },
      },
      headStyles: {
        font: 'helvetica',
        fontStyle: 'bold',
        fontSize: 8.5 * fontScale,
        textColor: [0, 0, 0],
        fillColor: [255, 255, 255],
        lineColor: [0, 0, 0],
        lineWidth: 0.22,
        cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
      },
    });
    drawSheetFooter(
      doc,
      pageWidth,
      pageHeight,
      marginX,
      effectiveKelas,
      student.name,
      student.nis,
      currentPageNo,
      fontScale
    );
  }

  // --- PAGE 3 (Closing Page) ---
  currentPageNo += 1;
  doc.addPage([pageWidth, pageHeight], 'portrait');
  let y3 =
    drawIdentityHeader(doc, student, school, marginX, contentWidth, 14, 'final', fontScale) + 2.5;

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

  autoTable(doc, {
    startY: y3,
    margin: { left: marginX, right: marginX },
    tableWidth: contentWidth,
    theme: 'grid',
    head: [
      [
        { content: 'No', styles: { halign: 'center' } },
        { content: 'Ekstrakurikuler', styles: { halign: 'center' } },
        { content: 'Keterangan', styles: { halign: 'center' } },
      ],
    ],
    body: ekskulDisplayRows.map((item, idx) => [
      { content: String(idx + 1), styles: { halign: 'center', valign: 'middle' } },
      { content: item.name || ' ', styles: { halign: 'left', valign: 'middle' } },
      { content: item.description || ' ', styles: { halign: 'left', valign: 'middle' } },
    ]),
    styles: {
      font: 'helvetica',
      fontSize: 8.4 * fontScale,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      fillColor: [255, 255, 255],
      cellPadding: { top: 1.6, right: 2.2, bottom: 1.6, left: 2.2 },
    },
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.5 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
    },
    columnStyles: {
      0: { cellWidth: 9.5 },
      1: { cellWidth: 56 },
      2: { cellWidth: contentWidth - 9.5 - 56 },
    },
  });

  y3 = getLastTableY(doc, y3 + 18) + 5;

  // Side-by-side Ketidakhadiran + Catatan Wali Kelas
  const gapMm = 5;
  const absWidth = Math.round(contentWidth * 0.365);
  const noteWidth = contentWidth - absWidth - gapMm;

  autoTable(doc, {
    startY: y3,
    margin: { left: marginX, right: pageWidth - marginX - absWidth },
    tableWidth: absWidth,
    theme: 'grid',
    head: [[{ content: 'Ketidakhadiran', colSpan: 2, styles: { halign: 'center' } }]],
    body: [
      ['Sakit', `:  ${student.attendance.sakit} hari`],
      ['Izin', `:  ${student.attendance.izin} hari`],
      ['Tanpa Keterangan', `:  ${student.attendance.tanpaKeterangan} hari`],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.4 * fontScale,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      fillColor: [255, 255, 255],
      cellPadding: { top: 1.5, right: 2, bottom: 1.5, left: 2 },
    },
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.5 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
    },
    columnStyles: {
      0: { cellWidth: absWidth * 0.56 },
      1: { cellWidth: absWidth * 0.44 },
    },
  });
  const absEndY = getLastTableY(doc, y3 + 22);

  const absBodyHeight = Math.max(17, absEndY - y3 - 6.8);
  autoTable(doc, {
    startY: y3,
    margin: { left: marginX + absWidth + gapMm, right: marginX },
    tableWidth: noteWidth,
    theme: 'grid',
    head: [[{ content: 'Catatan Wali Kelas', styles: { halign: 'center' } }]],
    body: [
      [
        {
          content: student.catatan || '-',
          styles: { halign: 'left', valign: 'middle', minCellHeight: absBodyHeight },
        },
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.4 * fontScale,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      fillColor: [255, 255, 255],
      cellPadding: { top: 2, right: 2.6, bottom: 2, left: 2.6 },
    },
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.5 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
    },
  });
  const noteEndY = getLastTableY(doc, y3 + 22);

  y3 = Math.max(absEndY, noteEndY) + 5;

  // Tanggapan Orang Tua/Wali Murid
  autoTable(doc, {
    startY: y3,
    margin: { left: marginX, right: marginX },
    tableWidth: contentWidth,
    theme: 'grid',
    head: [[{ content: 'Tanggapan Orang Tua/Wali Murid', styles: { halign: 'center' } }]],
    body: [
      [
        {
          content: student.tanggapanOrangTua?.trim() || ' ',
          styles: { halign: 'left', valign: 'top', minCellHeight: 19 },
        },
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.4 * fontScale,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      fillColor: [255, 255, 255],
      cellPadding: { top: 2.2, right: 2.8, bottom: 2.2, left: 2.8 },
    },
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.5 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
    },
  });

  y3 = getLastTableY(doc, y3 + 25) + 8;

  // Signatures Block
  const waliQrPayload = `Wali Kelas: ${school.waliKelasNama} | NIP: ${school.waliKelasNip} | Siswa: ${student.name} (${student.nis}) | Kelas: ${effectiveKelas} | Rerata: ${formatScore(finalAvg)}`;
  const kepsekQrPayload = `Kepala Sekolah: ${school.kepalaSekolahNama} | NIP: ${school.kepalaSekolahNip} | Sekolah: ${effectiveSchoolName} | Siswa: ${student.name} (${student.nis})`;

  const leftSignX = marginX + 4;
  const rightSignX = marginX + contentWidth * 0.67;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6 * fontScale);
  doc.setTextColor(0, 0, 0);

  doc.text('Orang Tua Murid', leftSignX, y3 + 4);
  if (printOptions.showParentSignLine) {
    doc.text('.................................', leftSignX, y3 + 24);
  }

  doc.text(school.kotaTanggal || '-', rightSignX, y3);
  doc.text('Wali Kelas', rightSignX, y3 + 4);
  if (printOptions.showQrSignatures) {
    drawVectorQrCode(doc, waliQrPayload, rightSignX + 4, y3 + 6, 14.5);
  }
  const waliNameY = y3 + 24;
  if (showWaliName) {
    doc.setFont('helvetica', 'bold');
    const waliName = school.waliKelasNama || '-';
    doc.text(waliName, rightSignX, waliNameY);
    const waliWidth = doc.getTextWidth(waliName);
    doc.setLineWidth(0.25);
    doc.line(rightSignX, waliNameY + 0.8, rightSignX + waliWidth, waliNameY + 0.8);
    doc.setFont('helvetica', 'normal');
    doc.text(`NIP ${school.waliKelasNip || '-'}`, rightSignX, waliNameY + 4.2);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.text('.................................', rightSignX, waliNameY);
    doc.text('NIP ...................................', rightSignX, waliNameY + 4.2);
  }
  const waliNipY = waliNameY + 4.2;

  // Kepala Sekolah position matches Pengaturan Hasil Cetak
  const kepsekY = waliNipY + 10;
  const kepsekAnchorX =
    ksPosition === 'below_wali'
      ? rightSignX
      : ksPosition === 'below_parent'
        ? leftSignX
        : pageWidth / 2;
  const kepsekAlign: 'left' | 'center' = ksPosition === 'center' ? 'center' : 'left';
  doc.text('Kepala Sekolah', kepsekAnchorX, kepsekY, { align: kepsekAlign });
  if (printOptions.showQrSignatures) {
    const qrX = ksPosition === 'center' ? kepsekAnchorX - 7.25 : kepsekAnchorX + 4;
    drawVectorQrCode(doc, kepsekQrPayload, qrX, kepsekY + 2, 14.5);
  }
  const kepsekNameY = kepsekY + 20;
  doc.setFont('helvetica', 'bold');
  const kepsekName = school.kepalaSekolahNama || '-';
  doc.text(kepsekName, kepsekAnchorX, kepsekNameY, { align: kepsekAlign });
  const kepsekWidth = doc.getTextWidth(kepsekName);
  const lineStartX =
    ksPosition === 'center' ? kepsekAnchorX - kepsekWidth / 2 : kepsekAnchorX;
  doc.line(lineStartX, kepsekNameY + 0.8, lineStartX + kepsekWidth, kepsekNameY + 0.8);
  doc.setFont('helvetica', 'normal');
  doc.text(`NIP ${school.kepalaSekolahNip || '-'}`, kepsekAnchorX, kepsekNameY + 4.2, {
    align: kepsekAlign,
  });

  drawSheetFooter(
    doc,
    pageWidth,
    pageHeight,
    marginX,
    effectiveKelas,
    student.name,
    student.nis,
    currentPageNo,
    fontScale
  );
}

function drawSumatifReportForStudent(
  doc: jsPDF,
  student: Student,
  school: SchoolConfig,
  subjects: Subject[],
  printOptions: PrintOptions,
  pageWidth: number,
  pageHeight: number,
  isFirstPageOfDoc: boolean,
  layoutSettings?: PrintLayoutSettings
) {
  const marginX = layoutSettings ? Math.max(8, Math.min(30, layoutSettings.marginLeftMm)) : 14;
  const contentWidth = pageWidth - marginX * 2;
  const ksPosition: KsSignaturePosition = layoutSettings?.ksSignaturePosition ?? 'center';
  const showWaliName = layoutSettings ? layoutSettings.showWaliName === 'show' : true;
  const fontScale = normalizeReportFontSize(printOptions.fontSize) / DEFAULT_REPORT_FONT_SIZE;
  const grouped = groupSubjects(subjects);
  const overall = calculateStudentOverallWithKkm(student, subjects, school.kkmDefault);
  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSchoolName = student.namaSekolah || school.namaSekolah || '-';

  if (!isFirstPageOfDoc) {
    doc.addPage([pageWidth, pageHeight], 'portrait');
  }

  let y =
    drawIdentityHeader(doc, student, school, marginX, contentWidth, 14, 'sumatif', fontScale) +
    3.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11 * fontScale);
  doc.setTextColor(0, 0, 0);
  doc.text('LAPORAN HASIL PENILAIAN SUMATIF SISWA', pageWidth / 2, y, { align: 'center' });
  y += 3.5;

  const body: RowInput[] = [];
  let runningNo = 0;
  for (const grp of grouped) {
    body.push([
      {
        content: grp.group,
        colSpan: 4,
        styles: { fontStyle: 'bold', halign: 'left' },
      },
    ]);
    for (const subj of grp.items) {
      runningNo += 1;
      const scores = student.scores[subj.id];
      const avg = calculateSubjectAverage(scores);
      const details = formatSumatifDetails(scores);
      body.push([
        { content: String(runningNo), styles: { halign: 'center', valign: 'middle' } },
        { content: subj.name, styles: { halign: 'left', valign: 'middle' } },
        { content: formatScore(avg), styles: { halign: 'center', valign: 'middle' } },
        { content: details, styles: { halign: 'left', valign: 'middle' } },
      ]);
    }
  }

  const noW = 9.5;
  const mapelW = 52;
  const avgW = 22;
  const detW = contentWidth - noW - mapelW - avgW;

  const startDocPage = doc.getNumberOfPages();
  let extraPages = 0;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, top: 12, bottom: 16 },
    tableWidth: contentWidth,
    theme: 'grid',
    head: [
      [
        { content: 'No', styles: { halign: 'center' } },
        { content: 'Mata Pelajaran', styles: { halign: 'center' } },
        { content: 'Rerata Nilai', styles: { halign: 'center' } },
        { content: 'Rincian Nilai Sumatif', styles: { halign: 'center' } },
      ],
    ],
    body,
    styles: {
      font: 'helvetica',
      fontSize: 8.2 * fontScale,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      fillColor: [255, 255, 255],
      cellPadding: { top: 1.3, right: 2, bottom: 1.3, left: 2 },
    },
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.4 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 1.7, right: 1.6, bottom: 1.7, left: 1.6 },
    },
    columnStyles: {
      0: { cellWidth: noW },
      1: { cellWidth: mapelW },
      2: { cellWidth: avgW },
      3: { cellWidth: detW },
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        extraPages += 1;
        drawSheetFooter(
          doc,
          pageWidth,
          pageHeight,
          marginX,
          effectiveKelas,
          student.name,
          student.nis,
          1 + extraPages,
          fontScale
        );
      }
    },
  });

  doc.setPage(startDocPage);
  drawSheetFooter(
    doc,
    pageWidth,
    pageHeight,
    marginX,
    effectiveKelas,
    student.name,
    student.nis,
    1,
    fontScale
  );
  doc.setPage(doc.getNumberOfPages());

  y = getLastTableY(doc, y + 40) + 4;

  // Attendance mini table
  const absW = Math.round(contentWidth * 0.46);
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: pageWidth - marginX - absW },
    tableWidth: absW,
    theme: 'grid',
    body: [
      ['Sakit', `:  ${student.attendance.sakit} hari`],
      ['Izin', `:  ${student.attendance.izin} hari`],
      ['Tanpa Keterangan', `:  ${student.attendance.tanpaKeterangan} hari`],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.2 * fontScale,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      fillColor: [255, 255, 255],
      cellPadding: { top: 1.3, right: 2, bottom: 1.3, left: 2 },
    },
    columnStyles: {
      0: { cellWidth: absW * 0.56 },
      1: { cellWidth: absW * 0.44 },
    },
  });

  y = getLastTableY(doc, y + 18) + 4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4 * fontScale);
  doc.text('Catatan Wali Kelas', marginX, y);
  y += 1.5;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    tableWidth: contentWidth,
    theme: 'grid',
    body: [
      [
        {
          content: student.catatan || '-',
          styles: { fontStyle: 'bolditalic', minCellHeight: 11, valign: 'middle' },
        },
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 8.4 * fontScale,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      fillColor: [255, 255, 255],
      cellPadding: { top: 2.2, right: 2.8, bottom: 2.2, left: 2.8 },
    },
  });

  y = getLastTableY(doc, y + 12) + 5;

  if (y + 66 > pageHeight - 16) {
    extraPages += 1;
    doc.addPage([pageWidth, pageHeight], 'portrait');
    y = 18;
  }

  // Signatures block
  const waliQrPayload = `Wali Kelas: ${school.waliKelasNama} | NIP: ${school.waliKelasNip} | Siswa: ${student.name} (${student.nis}) | Kelas: ${effectiveKelas} | Rerata: ${formatScore(overall.average)}`;
  const kepsekQrPayload = `Kepala Sekolah: ${school.kepalaSekolahNama} | NIP: ${school.kepalaSekolahNip} | Sekolah: ${effectiveSchoolName} | Siswa: ${student.name} (${student.nis})`;

  const leftSignX = marginX + 2;
  const rightSignX = marginX + contentWidth * 0.67;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5 * fontScale);
  doc.text('Mengetahui', leftSignX, y);
  doc.text('Orang Tua/Wali,', leftSignX, y + 4);
  if (printOptions.showParentSignLine) {
    doc.text('.................................', leftSignX, y + 23);
  }

  doc.text(school.kotaTanggal || '-', rightSignX, y);
  doc.text('Wali Kelas,', rightSignX, y + 4);
  if (printOptions.showQrSignatures) {
    drawVectorQrCode(doc, waliQrPayload, rightSignX + 4, y + 6, 14);
  }
  const waliNameY = y + 23;
  if (showWaliName) {
    doc.setFont('helvetica', 'bold');
    const waliName = school.waliKelasNama || '-';
    doc.text(waliName, rightSignX, waliNameY);
    const waliW = doc.getTextWidth(waliName);
    doc.setLineWidth(0.25);
    doc.line(rightSignX, waliNameY + 0.8, rightSignX + waliW, waliNameY + 0.8);
    doc.setFont('helvetica', 'normal');
    doc.text(`NIP. ${school.waliKelasNip || '-'}`, rightSignX, waliNameY + 4.2);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.text('.................................', rightSignX, waliNameY);
    doc.text('NIP. ...................................', rightSignX, waliNameY + 4.2);
  }
  const waliNipY = waliNameY + 4.2;

  const kepsekY = waliNipY + 10;
  const kepsekAnchorX =
    ksPosition === 'below_wali'
      ? rightSignX
      : ksPosition === 'below_parent'
        ? leftSignX
        : pageWidth / 2;
  const kepsekAlign: 'left' | 'center' = ksPosition === 'center' ? 'center' : 'left';
  doc.text('Mengetahui', kepsekAnchorX, kepsekY, { align: kepsekAlign });
  doc.text('Kepala Sekolah', kepsekAnchorX, kepsekY + 4, { align: kepsekAlign });
  if (printOptions.showQrSignatures) {
    const qrX = ksPosition === 'center' ? kepsekAnchorX - 7 : kepsekAnchorX + 4;
    drawVectorQrCode(doc, kepsekQrPayload, qrX, kepsekY + 5.8, 14);
  }
  const kepsekNameY = kepsekY + 23;
  doc.setFont('helvetica', 'bold');
  const kepsekName = school.kepalaSekolahNama || '-';
  doc.text(kepsekName, kepsekAnchorX, kepsekNameY, { align: kepsekAlign });
  const kepsekW = doc.getTextWidth(kepsekName);
  const lineStartX = ksPosition === 'center' ? kepsekAnchorX - kepsekW / 2 : kepsekAnchorX;
  doc.line(lineStartX, kepsekNameY + 0.8, lineStartX + kepsekW, kepsekNameY + 0.8);
  doc.setFont('helvetica', 'normal');
  doc.text(`NIP. ${school.kepalaSekolahNip || '-'}`, kepsekAnchorX, kepsekNameY + 4.2, {
    align: kepsekAlign,
  });

  drawSheetFooter(
    doc,
    pageWidth,
    pageHeight,
    marginX,
    effectiveKelas,
    student.name,
    student.nis,
    1 + extraPages,
    fontScale
  );
}

export function exportVectorReportPdf(params: {
  students: Student[];
  school: SchoolConfig;
  subjects: Subject[];
  printOptions: PrintOptions;
  waliKelasAccounts: WaliKelasAccount[];
  startPageNumber: number;
  fileName: string;
  layoutSettings?: PrintLayoutSettings;
  autoPrint?: boolean;
}): number {
  const {
    students,
    school,
    subjects,
    printOptions,
    waliKelasAccounts,
    startPageNumber,
    fileName,
    layoutSettings,
    autoPrint = false,
  } = params;

  const isF4 = printOptions.paperSize === 'F4';
  const pageWidth = isF4 ? 215 : 210;
  const pageHeight = isF4 ? 330 : 297;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, pageHeight],
    compress: true,
  });

  const format = printOptions.reportFormat === 'rapor_akhir' ? 'rapor_akhir' : 'sumatif';

  students.forEach((student, idx) => {
    const stClass = (student.kelas || school.kelas || '').trim();
    const matchedWali = resolveWaliAccountForClass(
      waliKelasAccounts,
      stClass,
      student.tahunPelajaran || school.tahunPelajaran
    );
    const effectiveSchool: SchoolConfig = matchedWali
      ? {
          ...school,
          waliKelasNama: matchedWali.fullName || school.waliKelasNama,
          waliKelasNip: matchedWali.nip || school.waliKelasNip,
        }
      : school;

    if (format === 'rapor_akhir') {
      drawFinalReportForStudent(
        doc,
        student,
        effectiveSchool,
        subjects,
        printOptions,
        startPageNumber,
        pageWidth,
        pageHeight,
        idx === 0,
        layoutSettings
      );
    } else {
      drawSumatifReportForStudent(
        doc,
        student,
        effectiveSchool,
        subjects,
        printOptions,
        pageWidth,
        pageHeight,
        idx === 0,
        layoutSettings
      );
    }
  });

  if (autoPrint) {
    doc.autoPrint();
  }
  doc.save(fileName);
  return doc.getNumberOfPages();
}

function drawKelasXReportForStudent(
  doc: jsPDF,
  student: Student,
  school: SchoolConfig,
  subjects: Subject[],
  params: {
    paperSize: 'A4' | 'F4';
    fontSize: number;
    showQrSignatures: boolean;
    showParentSignLine: boolean;
    startPageNumber: number;
    kenaikanKelas?: string;
    ekskulPredicates: string[];
    layoutSettings?: PrintLayoutSettings;
  },
  pageWidth: number,
  pageHeight: number,
  isFirstPageOfDoc: boolean
) {
  const {
    fontSize,
    showQrSignatures,
    showParentSignLine,
    startPageNumber,
    kenaikanKelas,
    ekskulPredicates,
    layoutSettings,
  } = params;

  const marginLeft = layoutSettings ? Math.max(5, Math.min(45, layoutSettings.marginLeftMm)) : 13;
  const marginRight = layoutSettings
    ? Math.max(5, Math.min(45, layoutSettings.marginRightMm))
    : 13;
  const marginTop = layoutSettings ? Math.max(5, Math.min(45, layoutSettings.marginTopMm)) : 12;
  const marginBottom = layoutSettings
    ? Math.max(5, Math.min(45, layoutSettings.marginBottomMm))
    : 12;
  const contentWidth = pageWidth - marginLeft - marginRight;
  const fontScale = normalizeReportFontSize(fontSize) / DEFAULT_REPORT_FONT_SIZE;
  const ksPosition: KsSignaturePosition = layoutSettings?.ksSignaturePosition ?? 'center';
  const showWaliName = layoutSettings ? layoutSettings.showWaliName === 'show' : true;

  const effectiveKelas = student.kelas || school.kelas || '-';
  const effectiveSchoolName = (student.namaSekolah || school.namaSekolah || '-').toUpperCase();
  const effectiveSemester = student.semester || school.semester || '2';

  const drawCustomFooter = (pageNo: number) => {
    const footerY = pageHeight - Math.max(7, marginBottom - 1);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.line(marginLeft, footerY - 3.6, pageWidth - marginRight, footerY - 3.6);
    doc.setFont('courier', 'bolditalic');
    doc.setFontSize(8.2 * fontScale);
    doc.setTextColor(0, 0, 0);
    doc.text(`${effectiveKelas}  |  ${(student.name || '-').toUpperCase()}  |  ${student.nis || '-'}`, marginLeft, footerY);
    doc.text(`Halaman   : ${pageNo}`, pageWidth - marginRight, footerY, { align: 'right' });
  };

  if (!isFirstPageOfDoc) {
    doc.addPage([pageWidth, pageHeight], 'portrait');
  }

  // ===== HALAMAN 1: LAPORAN HASIL BELAJAR =====
  let y1 = drawIdentityHeader(
    doc,
    student,
    school,
    marginLeft,
    contentWidth,
    marginTop + 2,
    'sumatif',
    fontScale
  );
  y1 += 4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5 * fontScale);
  doc.setTextColor(0, 0, 0);
  doc.text('LAPORAN HASIL BELAJAR', pageWidth / 2, y1, { align: 'center' });
  y1 += 4.5;

  const enrolledSet = new Set(
    student.enrolledSubjectIds && student.enrolledSubjectIds.length > 0
      ? student.enrolledSubjectIds
      : subjects.map((s) => s.id)
  );
  const activeSubjects = subjects.filter((s) => enrolledSet.has(s.id));
  const ipaComponents = getIpaComponentSubjects(subjects);
  const ipsComponents = getIpsComponentSubjects(subjects);

  const body: RowInput[] = [];
  if (activeSubjects.length === 0) {
    body.push([
      {
        content: 'Belum ada mata pelajaran yang dipilih untuk siswa ini.',
        colSpan: 4,
        styles: { halign: 'center', textColor: [80, 80, 80] },
      },
    ]);
  } else {
    body.push([
      {
        content: 'A. Kelompok Mata Pelajaran Umum',
        colSpan: 4,
        styles: { fontStyle: 'bold', halign: 'left', fillColor: [255, 255, 255] },
      },
    ]);
    activeSubjects.forEach((subj, idx) => {
      let finalScore = getFinalSubjectScore(student, subj.id);
      if (finalScore === null && isIpaCombinedSubject(subj)) {
        const compScores = ipaComponents
          .map((comp) => getFinalSubjectScore(student, comp.id))
          .filter((v): v is number => v !== null);
        if (compScores.length > 0) {
          finalScore = Math.round(compScores.reduce((sum, n) => sum + n, 0) / compScores.length);
        }
      } else if (finalScore === null && isIpsCombinedSubject(subj)) {
        const compScores = ipsComponents
          .map((comp) => getFinalSubjectScore(student, comp.id))
          .filter((v): v is number => v !== null);
        if (compScores.length > 0) {
          finalScore = Math.round(compScores.reduce((sum, n) => sum + n, 0) / compScores.length);
        }
      }
      const note =
        resolveCompetencyNote(
          subj.name,
          student.competencyNotes?.[subj.id],
          finalScore,
          school.kkmDefault
        ) || ' ';
      body.push([
        { content: String(idx + 1), styles: { halign: 'center', valign: 'middle' } },
        { content: subj.name, styles: { halign: 'left', valign: 'middle' } },
        {
          content: finalScore !== null ? formatFinalScore(finalScore) : '-',
          styles: { halign: 'center', valign: 'middle' },
        },
        { content: note, styles: { halign: 'left', valign: 'middle' } },
      ]);
    });
  }

  const noW = 9.5;
  const mapelW = 46;
  const scoreW = 19;
  const noteW = Math.max(40, contentWidth - noW - mapelW - scoreW);

  autoTable(doc, {
    startY: y1,
    margin: { left: marginLeft, right: marginRight, top: marginTop, bottom: marginBottom + 8 },
    theme: 'grid',
    head: [
      [
        { content: 'No', styles: { halign: 'center', valign: 'middle' } },
        { content: 'Mata Pelajaran', styles: { halign: 'center', valign: 'middle' } },
        { content: 'Nilai\nAkhir', styles: { halign: 'center', valign: 'middle' } },
        { content: 'Capaian Kompetensi', styles: { halign: 'center', valign: 'middle' } },
      ],
    ],
    body,
    columnStyles: {
      0: { cellWidth: noW },
      1: { cellWidth: mapelW },
      2: { cellWidth: scoreW },
      3: { cellWidth: noteW },
    },
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.5 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: { top: 1.8, right: 1.6, bottom: 1.8, left: 1.6 },
    },
    bodyStyles: {
      font: 'helvetica',
      fontSize: 8.1 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 1.7, right: 1.8, bottom: 1.7, left: 1.8 },
    },
  });

  drawCustomFooter(startPageNumber);

  // ===== HALAMAN 2: Kokurikuler, Ekstrakurikuler, Ketidakhadiran, Catatan, Kenaikan & Tanda Tangan =====
  doc.addPage([pageWidth, pageHeight], 'portrait');
  let y2 = drawIdentityHeader(
    doc,
    student,
    school,
    marginLeft,
    contentWidth,
    marginTop + 2,
    'sumatif',
    fontScale
  );
  y2 += 3;

  // Kokurikuler box
  autoTable(doc, {
    startY: y2,
    margin: { left: marginLeft, right: marginRight },
    theme: 'grid',
    head: [[{ content: 'Kokurikuler', styles: { halign: 'center' } }]],
    body: [
      [
        {
          content: student.kokurikuler?.trim() || '-',
          styles: { minCellHeight: 16, halign: 'left', valign: 'top' },
        },
      ],
    ],
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.5 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
    },
    bodyStyles: {
      font: 'helvetica',
      fontSize: 8.2 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 2, right: 2.5, bottom: 2, left: 2.5 },
    },
  });
  y2 = getLastTableY(doc, y2 + 22) + 5;

  // Ekstrakurikuler 4-column table
  const rawEkskul = student.ekstrakurikuler ?? [];
  const paddedEkskulCount = Math.max(2, rawEkskul.length);
  const ekskulRows: RowInput[] = Array.from({ length: paddedEkskulCount }, (_, i) => [
    { content: String(i + 1), styles: { halign: 'center', valign: 'top' } },
    { content: rawEkskul[i]?.name || ' ', styles: { halign: 'left', valign: 'top' } },
    { content: ekskulPredicates[i] || ' ', styles: { halign: 'center', valign: 'top' } },
    { content: rawEkskul[i]?.description || ' ', styles: { halign: 'left', valign: 'top' } },
  ]);

  autoTable(doc, {
    startY: y2,
    margin: { left: marginLeft, right: marginRight },
    theme: 'grid',
    head: [
      [
        { content: 'No', styles: { halign: 'center' } },
        { content: 'Kegiatan Ekstrakurikuler', styles: { halign: 'center' } },
        { content: 'Predikat', styles: { halign: 'center' } },
        { content: 'Keterangan', styles: { halign: 'center' } },
      ],
    ],
    body: ekskulRows,
    columnStyles: {
      0: { cellWidth: 9.5 },
      1: { cellWidth: 52 },
      2: { cellWidth: 26 },
      3: { cellWidth: Math.max(30, contentWidth - 87.5) },
    },
    headStyles: {
      font: 'helvetica',
      fontStyle: 'bold',
      fontSize: 8.5 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: { top: 1.6, right: 1.8, bottom: 1.6, left: 1.8 },
    },
    bodyStyles: {
      font: 'helvetica',
      fontSize: 8.2 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      minCellHeight: 8,
      cellPadding: { top: 1.8, right: 2, bottom: 1.8, left: 2 },
    },
  });
  y2 = getLastTableY(doc, y2 + 24) + 5;

  // Ketidakhadiran (left 52%)
  const sakitCount = Math.max(0, Math.floor(Number(student.attendance?.sakit) || 0));
  const izinCount = Math.max(0, Math.floor(Number(student.attendance?.izin) || 0));
  const alphaCount = Math.max(0, Math.floor(Number(student.attendance?.tanpaKeterangan) || 0));
  const absWidth = Math.max(68, contentWidth * 0.52);

  autoTable(doc, {
    startY: y2,
    margin: { left: marginLeft, right: pageWidth - marginLeft - absWidth },
    theme: 'grid',
    body: [
      ['Sakit', `:  ${sakitCount} hari`],
      ['Izin', `:  ${izinCount} hari`],
      ['Tanpa Keterangan', `:  ${alphaCount} hari`],
    ],
    columnStyles: {
      0: { cellWidth: absWidth * 0.55 },
      1: { cellWidth: absWidth * 0.45 },
    },
    bodyStyles: {
      font: 'helvetica',
      fontSize: 8.3 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
    },
  });
  y2 = getLastTableY(doc, y2 + 20) + 6;

  // Catatan Wali Kelas
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6 * fontScale);
  doc.setTextColor(0, 0, 0);
  doc.text('Catatan Wali Kelas', marginLeft, y2);
  y2 += 2.2;

  autoTable(doc, {
    startY: y2,
    margin: { left: marginLeft, right: marginRight },
    theme: 'grid',
    body: [
      [
        {
          content: student.catatan?.trim() || ' ',
          styles: { minCellHeight: 16, halign: 'left', valign: 'top' },
        },
      ],
    ],
    bodyStyles: {
      font: 'helvetica',
      fontSize: 8.3 * fontScale,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      cellPadding: { top: 2.2, right: 2.5, bottom: 2.2, left: 2.5 },
    },
  });
  y2 = getLastTableY(doc, y2 + 18) + 6;

  // Keterangan Kenaikan Kelas (disembunyikan otomatis saat Semester 1 / Ganjil)
  if (!isSemesterSatu(effectiveSemester)) {
    const effectiveKenaikan =
      kenaikanKelas?.trim() || getDefaultKenaikanKelas(student.kelas || school.kelas);
    autoTable(doc, {
      startY: y2,
      margin: { left: marginLeft, right: marginRight },
      theme: 'grid',
      body: [
        [
          {
            content: `Keterangan Kenaikan Kelas : ${effectiveKenaikan}`,
            styles: { fontStyle: 'bold', halign: 'center', valign: 'middle' },
          },
        ],
      ],
      bodyStyles: {
        font: 'helvetica',
        fontSize: 8.6 * fontScale,
        textColor: [0, 0, 0],
        fillColor: [255, 255, 255],
        lineColor: [0, 0, 0],
        lineWidth: 0.25,
        cellPadding: { top: 2.2, right: 2.5, bottom: 2.2, left: 2.5 },
      },
    });
    y2 = getLastTableY(doc, y2 + 9) + 9;
  } else {
    y2 += 4;
  }

  // 3-party Signatures block
  const waliQrPayload = `Dokumen sah Rapor ${effectiveSchoolName} | ${student.name} (${student.nis}) | Wali Kelas: ${school.waliKelasNama} | NIP: ${school.waliKelasNip}`;
  const ksQrPayload = `Dokumen sah Rapor ${effectiveSchoolName} | ${student.name} (${student.nis}) | Kepala Sekolah: ${school.kepalaSekolahNama} | NIP: ${school.kepalaSekolahNip}`;

  const leftSignX = marginLeft + 2;
  const rightSignX = marginLeft + contentWidth * 0.62;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5 * fontScale);
  doc.setTextColor(0, 0, 0);

  doc.text('Mengetahui', leftSignX, y2);
  doc.text('Orang Tua/Wali,', leftSignX, y2 + 4.2);
  if (showParentSignLine) {
    doc.text('........................................', leftSignX, y2 + 23);
  }

  doc.text(school.kotaTanggal || '-', rightSignX, y2);
  doc.text('Wali Kelas', rightSignX, y2 + 4.2);
  if (showQrSignatures) {
    drawVectorQrCode(doc, waliQrPayload, rightSignX + 4, y2 + 6, 14.5);
  }
  const waliNameY = y2 + 23;
  if (showWaliName) {
    doc.setFont('helvetica', 'bold');
    const waliName = school.waliKelasNama || '-';
    doc.text(waliName, rightSignX, waliNameY);
    const waliWidth = doc.getTextWidth(waliName);
    doc.setLineWidth(0.25);
    doc.line(rightSignX, waliNameY + 0.8, rightSignX + waliWidth, waliNameY + 0.8);
    doc.setFont('helvetica', 'normal');
    doc.text(`NIP. ${school.waliKelasNip || '-'}`, rightSignX, waliNameY + 4.2);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.text('........................................', rightSignX, waliNameY);
    doc.text('NIP. ...................................', rightSignX, waliNameY + 4.2);
  }

  const ksY = waliNameY + 12;
  const ksAnchorX =
    ksPosition === 'below_wali'
      ? rightSignX
      : ksPosition === 'below_parent'
        ? leftSignX
        : pageWidth / 2;
  const ksAlign: 'left' | 'center' = ksPosition === 'center' ? 'center' : 'left';
  doc.text('Mengetahui', ksAnchorX, ksY, { align: ksAlign });
  doc.text('Kepala Sekolah', ksAnchorX, ksY + 4.2, { align: ksAlign });
  if (showQrSignatures) {
    const qrX = ksPosition === 'center' ? ksAnchorX - 7.25 : ksAnchorX + 4;
    drawVectorQrCode(doc, ksQrPayload, qrX, ksY + 6, 14.5);
  }
  const ksNameY = ksY + 23;
  doc.setFont('helvetica', 'bold');
  const ksName = school.kepalaSekolahNama || '-';
  doc.text(ksName, ksAnchorX, ksNameY, { align: ksAlign });
  const ksWidth = doc.getTextWidth(ksName);
  const ksLineStart = ksPosition === 'center' ? ksAnchorX - ksWidth / 2 : ksAnchorX;
  doc.line(ksLineStart, ksNameY + 0.8, ksLineStart + ksWidth, ksNameY + 0.8);
  doc.setFont('helvetica', 'normal');
  doc.text(`NIP. ${school.kepalaSekolahNip || '-'}`, ksAnchorX, ksNameY + 4.2, {
    align: ksAlign,
  });

  drawCustomFooter(startPageNumber + 1);
}

export function exportKelasXVectorPdf(params: {
  students: Student[];
  school: SchoolConfig;
  subjects: Subject[];
  paperSize: 'A4' | 'F4';
  fontSize: number;
  showQrSignatures: boolean;
  showParentSignLine: boolean;
  waliKelasAccounts: WaliKelasAccount[];
  startPageNumber: number;
  fileName: string;
  layoutSettings?: PrintLayoutSettings;
  kenaikanKelasOverride?: string;
  ekskulPredicatesOverride?: string[];
  autoPrint?: boolean;
}): number {
  const {
    students,
    school,
    subjects,
    paperSize,
    fontSize,
    showQrSignatures,
    showParentSignLine,
    waliKelasAccounts,
    startPageNumber,
    fileName,
    layoutSettings,
    kenaikanKelasOverride,
    ekskulPredicatesOverride,
    autoPrint = false,
  } = params;

  const isF4 = paperSize === 'F4';
  const pageWidth = isF4 ? 215 : 210;
  const pageHeight = isF4 ? 330 : 297;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, pageHeight],
    compress: true,
  });

  students.forEach((student, idx) => {
    const stClass = (student.kelas || school.kelas || '').trim();
    const matchedWali = resolveWaliAccountForClass(
      waliKelasAccounts,
      stClass,
      student.tahunPelajaran || school.tahunPelajaran
    );
    const effectiveSchool: SchoolConfig = matchedWali
      ? {
          ...school,
          waliKelasNama: matchedWali.fullName || school.waliKelasNama,
          waliKelasNip: matchedWali.nip || school.waliKelasNip,
        }
      : school;
    const meta = loadKelasXReportMeta(student.id, student.kelas || school.kelas);

    drawKelasXReportForStudent(
      doc,
      student,
      effectiveSchool,
      subjects,
      {
        paperSize,
        fontSize,
        showQrSignatures,
        showParentSignLine,
        startPageNumber,
        kenaikanKelas: kenaikanKelasOverride ?? meta?.kenaikanKelas,
        ekskulPredicates: ekskulPredicatesOverride ?? meta?.ekskulPredicates ?? [],
        layoutSettings,
      },
      pageWidth,
      pageHeight,
      idx === 0
    );
  });

  if (autoPrint) {
    doc.autoPrint();
  }
  doc.save(fileName);
  return doc.getNumberOfPages();
}
