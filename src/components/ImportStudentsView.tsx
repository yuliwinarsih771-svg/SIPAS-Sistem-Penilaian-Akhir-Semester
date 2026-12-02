import { useEffect, useMemo, useRef, useState } from 'react';
import type { Row } from 'write-excel-file/browser';
import {
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { ImportStudentPayloadItem } from '../services/apiClient';
import { SchoolConfig, Student } from '../types/sas';

interface ImportStudentsViewProps {
  students: Student[];
  school: SchoolConfig;
  availableClasses: string[];
  selectedClass: string;
  onImportStudents: (payload: {
    students: ImportStudentPayloadItem[];
    duplicateMode: 'skip' | 'update' | 'add';
    applySchoolFromFirst: boolean;
  }) => Promise<{
    importedCount: number;
    updatedCount: number;
    skippedCount: number;
  }>;
  onCreateClass: (className: string) => void;
  onGoToLedger: () => void;
}

const TEMPLATE_HEADERS = [
  'Nama',
  'NIS',
  'NISN',
  'Nama Sekolah',
  'ALAMAT',
  'Kelas',
  'Fase',
  'Semester',
  'Tahun',
];

function sanitizeCsvCell(value: string): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((c) => c.trim());
  }
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function splitNisNisn(raw: string): { nis: string; nisn: string } {
  const cleaned = raw.trim();
  if (!cleaned) return { nis: '-', nisn: '-' };
  if (cleaned.includes('/')) {
    const parts = cleaned.split('/').map((p) => p.trim());
    return {
      nis: parts[0] || '-',
      nisn: parts[1] || '-',
    };
  }
  return { nis: cleaned, nisn: '-' };
}

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isNameHeader(norm: string): boolean {
  return (
    norm === 'nama' ||
    norm === 'namasiswa' ||
    norm === 'namalengkap' ||
    norm === 'namapesertadidik' ||
    (norm.startsWith('nama') && !norm.includes('sekolah'))
  );
}

function mapRowsToStudents(
  parsedRows: string[][],
  defaultSchool: SchoolConfig,
  fallbackClass: string
): ImportStudentPayloadItem[] {
  const nonEmptyRows = parsedRows.filter((row) => row.some((cell) => cell.trim() !== ''));
  if (nonEmptyRows.length === 0) return [];

  let headerRowIdx = -1;
  const maxHeaderScan = Math.min(5, nonEmptyRows.length);
  for (let r = 0; r < maxHeaderScan; r++) {
    const rowNorm = nonEmptyRows[r].map(normalizeHeaderKey);
    if (
      rowNorm.some(isNameHeader) ||
      rowNorm.includes('nisnisn') ||
      (rowNorm.includes('nis') && rowNorm.includes('nisn')) ||
      rowNorm.includes('nis') ||
      rowNorm.includes('namasekolah')
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const looksLikeNineCols =
    nonEmptyRows[0].length >= 9 || !String(nonEmptyRows[0][1] ?? '').includes('/');

  const colIndex = looksLikeNineCols
    ? {
        name: 0,
        nisNisn: -1,
        nis: 1,
        nisn: 2,
        namaSekolah: 3,
        alamat: 4,
        kelas: 5,
        fase: 6,
        semester: 7,
        tahun: 8,
      }
    : {
        name: 0,
        nisNisn: 1,
        nis: -1,
        nisn: -1,
        namaSekolah: 2,
        alamat: 3,
        kelas: 4,
        fase: 5,
        semester: 6,
        tahun: 7,
      };

  let startRow = 0;
  if (headerRowIdx >= 0) {
    startRow = headerRowIdx + 1;
    const headerNorm = nonEmptyRows[headerRowIdx].map(normalizeHeaderKey);
    const foundName = headerNorm.findIndex(isNameHeader);
    colIndex.name = foundName >= 0 ? foundName : 0;
    colIndex.nisNisn = headerNorm.findIndex((h) => h === 'nisnisn');
    colIndex.nis = headerNorm.findIndex((h) => h === 'nis');
    colIndex.nisn = headerNorm.findIndex((h) => h === 'nisn');
    colIndex.namaSekolah = headerNorm.findIndex(
      (h) => h === 'namasekolah' || h === 'sekolah' || h === 'asalsekolah'
    );
    colIndex.alamat = headerNorm.findIndex((h) => h === 'alamat' || h === 'alamatsekolah');
    colIndex.kelas = headerNorm.findIndex((h) => h === 'kelas' || h === 'rombel');
    colIndex.fase = headerNorm.findIndex((h) => h === 'fase');
    colIndex.semester = headerNorm.findIndex((h) => h === 'semester' || h === 'smt');
    colIndex.tahun = headerNorm.findIndex(
      (h) => h === 'tahun' || h === 'tahunpelajaran' || h === 'tahunajaran'
    );
  }

  const effectiveDefaultClass =
    (fallbackClass !== 'ALL' ? fallbackClass.trim() : '') || defaultSchool.kelas || 'X-7';
  const results: ImportStudentPayloadItem[] = [];

  for (let i = startRow; i < nonEmptyRows.length; i++) {
    const cols = nonEmptyRows[i];
    const name = (colIndex.name >= 0 ? cols[colIndex.name] ?? '' : cols[0] ?? '')
      .trim()
      .toUpperCase();
    if (!name) continue;

    let nis = '-';
    let nisn = '-';
    if (colIndex.nis >= 0 || colIndex.nisn >= 0) {
      if (colIndex.nis >= 0 && cols[colIndex.nis]) nis = cols[colIndex.nis].trim();
      if (colIndex.nisn >= 0 && cols[colIndex.nisn]) nisn = cols[colIndex.nisn].trim();
    } else if (colIndex.nisNisn >= 0 && cols[colIndex.nisNisn]) {
      const split = splitNisNisn(cols[colIndex.nisNisn]);
      nis = split.nis;
      nisn = split.nisn;
    }

    const namaSekolah =
      colIndex.namaSekolah >= 0 ? (cols[colIndex.namaSekolah] ?? '').trim() : '';
    const alamatSekolah = colIndex.alamat >= 0 ? (cols[colIndex.alamat] ?? '').trim() : '';
    const kelas =
      (colIndex.kelas >= 0 ? (cols[colIndex.kelas] ?? '').trim() : '') || effectiveDefaultClass;
    const fase = colIndex.fase >= 0 ? (cols[colIndex.fase] ?? '').trim() : '';
    const semester = colIndex.semester >= 0 ? (cols[colIndex.semester] ?? '').trim() : '';
    const tahunPelajaran = colIndex.tahun >= 0 ? (cols[colIndex.tahun] ?? '').trim() : '';

    results.push({
      name,
      nis,
      nisn,
      kelas,
      ...(namaSekolah ? { namaSekolah: namaSekolah.toUpperCase() } : {}),
      ...(alamatSekolah ? { alamatSekolah: alamatSekolah.toUpperCase() } : {}),
      ...(fase ? { fase } : {}),
      ...(semester ? { semester } : {}),
      ...(tahunPelajaran ? { tahunPelajaran } : {}),
    });
  }

  return results;
}

function parseImportText(
  rawText: string,
  defaultSchool: SchoolConfig,
  fallbackClass: string
): ImportStudentPayloadItem[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const lines = trimmed.split(/\r?\n/);
  const keyValueRegex =
    /^(nama|nis\s*\/?\s*nisn|nis|nisn|nama sekolah|alamat|kelas|fase|semester|tahun(?:\s*pelajaran)?)\s*:(.*)$/i;

  const nonEmptyLines = lines.map((l) => l.trim()).filter(Boolean);
  const keyValueMatches = nonEmptyLines.filter((l) => keyValueRegex.test(l)).length;

  const effectiveFallback =
    (fallbackClass !== 'ALL' ? fallbackClass.trim() : '') || defaultSchool.kelas || 'X-7';

  // Mode A: Key-Value block format ("Nama: ...", "NIS/NISN: ...", etc.)
  if (keyValueMatches >= 2 && keyValueMatches >= Math.floor(nonEmptyLines.length / 2)) {
    const records: ImportStudentPayloadItem[] = [];
    let current: Partial<ImportStudentPayloadItem> & { rawNisNisn?: string } = {};

    const flushCurrent = () => {
      if (!current.name && !current.nis && !current.kelas) return;
      const nisParsed = current.rawNisNisn ? splitNisNisn(current.rawNisNisn) : null;
      records.push({
        name: (current.name || '').trim().toUpperCase(),
        nis: current.nis || nisParsed?.nis || '-',
        nisn: current.nisn || nisParsed?.nisn || '-',
        kelas: (current.kelas || effectiveFallback).trim(),
        namaSekolah: current.namaSekolah?.trim() || undefined,
        alamatSekolah: current.alamatSekolah?.trim() || undefined,
        fase: current.fase?.trim() || undefined,
        semester: current.semester?.trim() || undefined,
        tahunPelajaran: current.tahunPelajaran?.trim() || undefined,
      });
      current = {};
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushCurrent();
        continue;
      }
      const match = line.match(keyValueRegex);
      if (!match) continue;
      const key = match[1].toLowerCase().replace(/\s+/g, '');
      const val = match[2].trim();

      if (key === 'nama') {
        if (current.name) flushCurrent();
        current.name = val;
      } else if (key === 'nis/nisn' || key === 'nisnisn') {
        current.rawNisNisn = val;
      } else if (key === 'nis') {
        current.nis = val || '-';
      } else if (key === 'nisn') {
        current.nisn = val || '-';
      } else if (key === 'namasekolah') {
        current.namaSekolah = val;
      } else if (key === 'alamat') {
        current.alamatSekolah = val;
      } else if (key === 'kelas') {
        current.kelas = val;
      } else if (key === 'fase') {
        current.fase = val;
      } else if (key === 'semester') {
        current.semester = val;
      } else if (key === 'tahun' || key === 'tahunpelajaran') {
        current.tahunPelajaran = val;
      }
    }
    flushCurrent();
    return records.filter((r) => r.name.length > 0);
  }

  // Mode B: Tabular CSV / TSV / Semicolon format
  const sampleLine = nonEmptyLines[0] ?? '';
  const delimiter = sampleLine.includes('\t')
    ? '\t'
    : sampleLine.includes(';')
      ? ';'
      : ',';

  const parsedRows = nonEmptyLines.map((line) => splitDelimitedLine(line, delimiter));
  return mapRowsToStudents(parsedRows, defaultSchool, fallbackClass);
}

export function ImportStudentsView({
  students,
  school,
  availableClasses,
  selectedClass,
  onImportStudents,
  onCreateClass,
  onGoToLedger,
}: ImportStudentsViewProps) {
  const [templateClass, setTemplateClass] = useState<string>(() => {
    if (selectedClass && selectedClass !== 'ALL') return selectedClass;
    return availableClasses[0] ?? school.kelas ?? 'X-7';
  });
  const [showNewClassInput, setShowNewClassInput] = useState(false);
  const [newClassInput, setNewClassInput] = useState('');
  const [includeExistingInDownload, setIncludeExistingInDownload] = useState(true);

  const [rawText, setRawText] = useState('');
  const [manualRows, setManualRows] = useState<ImportStudentPayloadItem[] | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update' | 'add'>('update');
  const [applySchoolFromFirst, setApplySchoolFromFirst] = useState(false);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Sync templateClass when selectedClass changes from Menu Kelas or if a class is removed
  useEffect(() => {
    if (selectedClass && selectedClass !== 'ALL') {
      setTemplateClass(selectedClass);
    } else if (
      templateClass !== 'ALL' &&
      availableClasses.length > 0 &&
      !availableClasses.includes(templateClass)
    ) {
      setTemplateClass(availableClasses[0]);
    }
  }, [selectedClass, availableClasses]);

  const classStudentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const cls of availableClasses) {
      map.set(cls, 0);
    }
    for (const st of students) {
      const k = (st.kelas || school.kelas || '').trim();
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [availableClasses, students, school.kelas]);

  // Students belonging to the chosen class for Excel export
  const studentsForChosenClass = useMemo(() => {
    if (templateClass === 'ALL') {
      return [...students].sort((a, b) => {
        const cmp = (a.kelas || '').localeCompare(b.kelas || '');
        return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
      });
    }
    return students
      .filter((s) => (s.kelas || school.kelas || '').trim() === templateClass)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students, templateClass, school.kelas]);

  // Exact rows that will go into the Excel template / export for the chosen class
  const templateExportRows = useMemo(() => {
    const targetKelas =
      templateClass === 'ALL' ? availableClasses[0] || school.kelas || 'X-7' : templateClass;

    if (includeExistingInDownload && studentsForChosenClass.length > 0) {
      return studentsForChosenClass.map((st) => [
        st.name,
        st.nis || '-',
        st.nisn || '-',
        st.namaSekolah || school.namaSekolah || 'SMA NEGERI 2 PASURUAN',
        st.alamatSekolah || school.alamatSekolah || 'JL. PANGLIMA SUDIRMAN 163',
        st.kelas || targetKelas,
        st.fase || school.fase || 'E',
        st.semester || school.semester || '2',
        st.tahunPelajaran || school.tahunPelajaran || '2024/2025',
      ]);
    }

    return [
      [
        'CONTOH SISWA 1',
        '13201',
        '0098112201',
        school.namaSekolah || 'SMA NEGERI 2 PASURUAN',
        school.alamatSekolah || 'JL. PANGLIMA SUDIRMAN 163',
        targetKelas,
        school.fase || 'E',
        school.semester || '2',
        school.tahunPelajaran || '2024/2025',
      ],
      [
        'CONTOH SISWA 2',
        '13202',
        '0098112202',
        school.namaSekolah || 'SMA NEGERI 2 PASURUAN',
        school.alamatSekolah || 'JL. PANGLIMA SUDIRMAN 163',
        targetKelas,
        school.fase || 'E',
        school.semester || '2',
        school.tahunPelajaran || '2024/2025',
      ],
    ];
  }, [includeExistingInDownload, studentsForChosenClass, templateClass, availableClasses, school]);

  const effectiveFallbackClass =
    templateClass !== 'ALL' ? templateClass : availableClasses[0] || school.kelas || 'X-7';

  const parsedStudents = useMemo(() => {
    if (manualRows !== null) return manualRows;
    return parseImportText(rawText, school, effectiveFallbackClass);
  }, [manualRows, rawText, school, effectiveFallbackClass]);

  const validStudents = useMemo(
    () => parsedStudents.filter((s) => s.name.trim().length > 0),
    [parsedStudents]
  );

  const previewWithMatch = useMemo(() => {
    return parsedStudents.map((item) => {
      const existing =
        item.name.trim().length > 0
          ? students.find((st) => {
              const sameNis =
                item.nis !== '-' &&
                st.nis !== '-' &&
                st.nis.toLowerCase() === item.nis.toLowerCase();
              const sameNameAndClass =
                st.name.toLowerCase() === item.name.toLowerCase() &&
                st.kelas.toLowerCase() === item.kelas.toLowerCase();
              return sameNis || sameNameAndClass;
            })
          : undefined;
      return {
        ...item,
        isExisting: Boolean(existing),
      };
    });
  }, [parsedStudents, students]);

  function handleSaveInlineNewClass(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newClassInput.trim().toUpperCase();
    if (!cleaned) return;
    onCreateClass(cleaned);
    setTemplateClass(cleaned);
    setNewClassInput('');
    setShowNewClassInput(false);
    setFeedback(`Kelas ${cleaned} ditambahkan dan dipilih untuk templat Excel.`);
    setErrorMsg(null);
  }

  async function handleDownloadExcelTemplate() {
    setErrorMsg(null);
    const label = templateClass === 'ALL' ? 'Semua_Kelas' : `Kelas_${templateClass}`;
    const sheetTitle =
      templateClass === 'ALL'
        ? 'Semua Kelas'
        : `Kelas ${templateClass}`.replace(/[\\/*?:[\]]/g, '').slice(0, 31);
    const fileName = `Templat_Import_Siswa_${label.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`;

    const headerRow: Row = TEMPLATE_HEADERS.map((title) => ({
      value: title,
      type: String,
      fontWeight: 'bold',
      backgroundColor: '#1E40AF',
      color: '#FFFFFF',
      align: 'center',
      alignVertical: 'center',
      borderColor: '#CBD5E1',
      borderStyle: 'thin',
    }));

    const dataRows: Row[] = templateExportRows.map((cols) => [
      { value: cols[0], type: String, borderColor: '#E2E8F0', borderStyle: 'thin' },
      {
        value: cols[1],
        type: String,
        align: 'center',
        borderColor: '#E2E8F0',
        borderStyle: 'thin',
      },
      {
        value: cols[2],
        type: String,
        align: 'center',
        borderColor: '#E2E8F0',
        borderStyle: 'thin',
      },
      { value: cols[3], type: String, borderColor: '#E2E8F0', borderStyle: 'thin' },
      { value: cols[4], type: String, borderColor: '#E2E8F0', borderStyle: 'thin' },
      {
        value: cols[5],
        type: String,
        align: 'center',
        borderColor: '#E2E8F0',
        borderStyle: 'thin',
      },
      {
        value: cols[6],
        type: String,
        align: 'center',
        borderColor: '#E2E8F0',
        borderStyle: 'thin',
      },
      {
        value: cols[7],
        type: String,
        align: 'center',
        borderColor: '#E2E8F0',
        borderStyle: 'thin',
      },
      {
        value: cols[8],
        type: String,
        align: 'center',
        borderColor: '#E2E8F0',
        borderStyle: 'thin',
      },
    ]);

    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile([headerRow, ...dataRows], {
        sheet: sheetTitle,
        stickyRowsCount: 1,
        columns: [
          { width: 32 },
          { width: 14 },
          { width: 18 },
          { width: 28 },
          { width: 32 },
          { width: 12 },
          { width: 10 },
          { width: 12 },
          { width: 16 },
        ],
      }).toFile(fileName);

      const classDisplay = templateClass === 'ALL' ? 'Semua Kelas' : `Kelas ${templateClass}`;
      setFeedback(
        `File Excel (.xlsx) untuk ${classDisplay} berhasil diunduh (${templateExportRows.length} baris).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membuat file templat Excel (.xlsx).'
      );
    }
  }

  function handleDownloadCsvTemplate() {
    const label = templateClass === 'ALL' ? 'Semua_Kelas' : `Kelas_${templateClass}`;
    const csvContent =
      '\uFEFF' +
      [
        TEMPLATE_HEADERS.map(sanitizeCsvCell).join(','),
        ...templateExportRows.map((row) => row.map(sanitizeCsvCell).join(',')),
      ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Templat_Import_Siswa_${label.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyTemplateHeaders() {
    const headerLine = TEMPLATE_HEADERS.join('\t');
    await navigator.clipboard.writeText(headerLine).catch(() => {});
    setFeedback(
      'Header templat 9 kolom (NIS & NISN terpisah) berhasil disalin. Tempel langsung di baris 1 Excel.'
    );
    setErrorMsg(null);
  }

  function handleFillKeyValueExample() {
    setManualRows(null);
    setUploadedFileName(null);
    setRawText(
      `Nama: RIZKY PRATAMA\nNIS: 13205\nNISN: 0098123456\nNama Sekolah: ${school.namaSekolah || 'SMA NEGERI 2 PASURUAN'}\nALAMAT: ${school.alamatSekolah || 'JL. PANGLIMA SUDIRMAN 163'}\nKelas: ${effectiveFallbackClass}\nFase: ${school.fase || 'E'}\nSemester: ${school.semester || '2'}\nTahun: ${school.tahunPelajaran || '2024/2025'}`
    );
    setFeedback(null);
    setErrorMsg(null);
  }

  function handleAddManualRow() {
    setErrorMsg(null);
    const baseList = manualRows !== null ? [...manualRows] : [...parsedStudents];
    baseList.push({
      name: '',
      nis: '',
      nisn: '',
      kelas: effectiveFallbackClass,
      namaSekolah: school.namaSekolah || '',
      alamatSekolah: school.alamatSekolah || '',
      fase: school.fase || 'E',
      semester: school.semester || '2',
      tahunPelajaran: school.tahunPelajaran || '2024/2025',
    });
    setManualRows(baseList);
  }

  function handleUpdatePreviewRow(idx: number, patch: Partial<ImportStudentPayloadItem>) {
    const baseList = manualRows !== null ? [...manualRows] : [...parsedStudents];
    if (!baseList[idx]) return;
    baseList[idx] = { ...baseList[idx], ...patch };
    setManualRows(baseList);
  }

  function handleRemovePreviewRow(idx: number) {
    const baseList = manualRows !== null ? [...manualRows] : [...parsedStudents];
    baseList.splice(idx, 1);
    setManualRows(baseList.length > 0 ? baseList : null);
    if (baseList.length === 0) {
      setRawText('');
      setUploadedFileName(null);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setFeedback(null);

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.xlsx')) {
      try {
        const { default: readXlsxFile } = await import('read-excel-file/browser');
        const sheets = await readXlsxFile(file);
        const nonEmptySheet =
          sheets.find((s) =>
            s.data.some((row) => row.some((cell) => cell !== null && String(cell).trim() !== ''))
          ) ?? sheets[0];

        if (!nonEmptySheet) {
          setErrorMsg('File Excel kosong atau tidak memiliki sheet data.');
          e.target.value = '';
          return;
        }

        const stringRows = nonEmptySheet.data.map((row) =>
          row.map((cell) => {
            if (cell === null || cell === undefined) return '';
            if (cell instanceof Date) return cell.toLocaleDateString('id-ID');
            return String(cell).trim();
          })
        );
        const parsed = mapRowsToStudents(stringRows, school, effectiveFallbackClass);
        setManualRows(parsed);
        setUploadedFileName(file.name);
        setRawText(stringRows.map((r) => r.join('\t')).join('\n'));

        if (parsed.length === 0) {
          setErrorMsg(
            `File "${file.name}" terbaca, tetapi belum ada baris siswa yang memiliki kolom Nama terisi.`
          );
        } else {
          setFeedback(
            `File Excel "${file.name}" berhasil dibaca (${parsed.length} siswa). Klik "Import ${parsed.length} Siswa ke Database" untuk menyimpan.`
          );
        }
      } catch {
        setErrorMsg(
          'Gagal membaca file Excel (.xlsx). Pastikan format file valid (.xlsx) sesuai templat.'
        );
      }
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setManualRows(null);
      setUploadedFileName(file.name);
      setRawText(String(reader.result ?? ''));
      setFeedback(`File "${file.name}" dimuat. Periksa pratinjau di bawah lalu klik Import Siswa.`);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function handleSubmitImport() {
    setErrorMsg(null);
    setFeedback(null);

    if (validStudents.length === 0) {
      setErrorMsg(
        'Belum ada data siswa yang siap diimpor. Unggah file Excel (.xlsx/.csv), tempel data dari Excel pada kotak teks, atau klik "+ Tambah Baris" untuk mengisi langsung.'
      );
      textareaRef.current?.focus();
      return;
    }

    setImporting(true);
    try {
      const normalizedPayload: ImportStudentPayloadItem[] = validStudents.map((item) => ({
        ...item,
        name: item.name.trim().toUpperCase(),
        nis: item.nis.trim() || '-',
        nisn: item.nisn.trim() || '-',
        kelas: item.kelas.trim() || effectiveFallbackClass,
      }));

      const res = await onImportStudents({
        students: normalizedPayload,
        duplicateMode,
        applySchoolFromFirst,
      });
      setFeedback(
        `Berhasil! ${res.importedCount} siswa baru ditambahkan ke database, ${res.updatedCount} diperbarui, ${res.skippedCount} dilewati.`
      );
      setRawText('');
      setManualRows(null);
      setUploadedFileName(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengimpor data siswa ke database.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Template Info, Class Picker & Excel Download Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900">
              Templat Excel Import Siswa (9 Kolom Identitas Rapor — NIS &amp; NISN Terpisah)
            </h2>
            <p className="text-xs text-slate-500">
              Semua kelas yang sudah dibuat otomatis muncul pada pilihan{' '}
              <strong>Untuk Kelas Berapa</strong>. File Excel yang diunduh otomatis menyesuaikan
              daftar siswa &amp; nama kelas yang dipilih.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2.5 shrink-0">
            <div>
              <label
                htmlFor="template-class-select"
                className="block text-[11px] font-medium text-slate-600 mb-1"
              >
                Untuk Kelas Berapa:
              </label>
              <select
                id="template-class-select"
                value={templateClass}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__NEW__') {
                    setShowNewClassInput(true);
                    return;
                  }
                  setShowNewClassInput(false);
                  setTemplateClass(val);
                }}
                className="px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[180px]"
              >
                {availableClasses.map((cls) => {
                  const count = classStudentCounts.get(cls) ?? 0;
                  return (
                    <option key={cls} value={cls}>
                      Kelas {cls} ({count} siswa)
                    </option>
                  );
                })}
                <option value="ALL">Semua Kelas ({students.length} siswa)</option>
                <option value="__NEW__">+ Tambah Kelas Baru...</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleDownloadExcelTemplate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Excel (.xlsx)
            </button>

            <button
              type="button"
              onClick={handleDownloadCsvTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Templat CSV
            </button>

            <button
              type="button"
              onClick={handleCopyTemplateHeaders}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
              Salin Header
            </button>

            <button
              type="button"
              onClick={handleFillKeyValueExample}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Contoh Label
            </button>
          </div>
        </div>

        {/* Inline Create New Class Row if user picks "+ Tambah Kelas Baru..." */}
        {showNewClassInput && (
          <form
            onSubmit={handleSaveInlineNewClass}
            className="flex flex-wrap items-center gap-2 p-3 bg-slate-50 border border-slate-200 rounded-md"
          >
            <label htmlFor="inline-new-class" className="text-xs font-medium text-slate-700">
              Nama Kelas Baru:
            </label>
            <input
              id="inline-new-class"
              type="text"
              required
              value={newClassInput}
              onChange={(e) => setNewClassInput(e.target.value)}
              placeholder="Misal: X-9 atau XI-1"
              className="px-3 py-1.5 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:border-blue-700 w-44"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-800 rounded hover:bg-blue-900"
            >
              Simpan Kelas
            </button>
            <button
              type="button"
              onClick={() => setShowNewClassInput(false)}
              className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900"
            >
              Batal
            </button>
          </form>
        )}

        {/* Option for existing students vs blank template */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeExistingInDownload}
              onChange={(e) => setIncludeExistingInDownload(e.target.checked)}
              className="accent-blue-800 rounded"
            />
            Sertakan siswa yang sudah terdaftar pada{' '}
            <strong>
              {templateClass === 'ALL' ? 'Semua Kelas' : `Kelas ${templateClass}`}
            </strong>{' '}
            ({studentsForChosenClass.length} siswa) di file Excel yang diunduh
          </label>
          <span className="text-[11px] text-slate-500">
            Menampilkan pratinjau isi Excel ({templateExportRows.length} baris)
          </span>
        </div>

        {/* Exact Excel Content Preview for Selected Class */}
        <div className="border border-slate-200 rounded-md overflow-x-auto bg-slate-50 max-h-60">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-blue-900 text-white font-semibold sticky top-0">
                {TEMPLATE_HEADERS.map((col) => (
                  <th key={col} className="py-2 px-3 whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {templateExportRows.map((cols, idx) => (
                <tr key={idx} className="bg-white text-slate-700 font-mono-num">
                  <td className="py-2 px-3 whitespace-nowrap font-medium text-slate-900">
                    {cols[0]}
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap">{cols[1]}</td>
                  <td className="py-2 px-3 whitespace-nowrap">{cols[2]}</td>
                  <td className="py-2 px-3 whitespace-nowrap">{cols[3]}</td>
                  <td className="py-2 px-3 whitespace-nowrap">{cols[4]}</td>
                  <td className="py-2 px-3 font-semibold text-blue-900 whitespace-nowrap">
                    {cols[5]}
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap">{cols[6]}</td>
                  <td className="py-2 px-3 whitespace-nowrap">{cols[7]}</td>
                  <td className="py-2 px-3 whitespace-nowrap">{cols[8]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Input / Upload Excel / Paste Section */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Unggah File Excel (.xlsx) atau Tempel Data Siswa
            </h3>
            <p className="text-xs text-slate-500">
              {uploadedFileName
                ? `File aktif: ${uploadedFileName}`
                : 'Unggah file Excel (.xlsx / .csv) sesuai templat, tempel baris langsung dari Excel, atau tambah baris manual.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Pilih File Excel (.xlsx / .csv)
            </button>
            <button
              type="button"
              onClick={handleAddManualRow}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Baris
            </button>
          </div>
        </div>

        <textarea
          ref={textareaRef}
          rows={6}
          value={rawText}
          onChange={(e) => {
            setManualRows(null);
            setUploadedFileName(null);
            setErrorMsg(null);
            setRawText(e.target.value);
          }}
          placeholder={`Unggah file Excel (.xlsx) di tombol atas, atau tempel data langsung dari Excel / format label:\n\nNama: NAMA SISWA\nNIS: 13205\nNISN: 0098123456\nNama Sekolah: ${school.namaSekolah}\nALAMAT: ${school.alamatSekolah}\nKelas: ${effectiveFallbackClass}\nFase: ${school.fase}\nSemester: ${school.semester}\nTahun: ${school.tahunPelajaran}`}
          className="w-full px-3 py-2.5 text-xs font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
        />

        {/* Import Options */}
        <div className="pt-2 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs text-slate-700">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-medium text-slate-900">Jika NIS / Nama sudah ada:</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="dupMode"
                checked={duplicateMode === 'update'}
                onChange={() => setDuplicateMode('update')}
                className="accent-blue-800"
              />
              Perbarui identitas siswa
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="dupMode"
                checked={duplicateMode === 'skip'}
                onChange={() => setDuplicateMode('skip')}
                className="accent-blue-800"
              />
              Lewati baris yang sama
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="dupMode"
                checked={duplicateMode === 'add'}
                onChange={() => setDuplicateMode('add')}
                className="accent-blue-800"
              />
              Tetap tambahkan baru
            </label>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={applySchoolFromFirst}
              onChange={(e) => setApplySchoolFromFirst(e.target.checked)}
              className="accent-blue-800 rounded"
            />
            Perbarui Pengaturan Sekolah (Sekolah, Alamat, Fase, Semester, Tahun) dari baris pertama
          </label>
        </div>

        {/* Parsed Preview & Editable Table */}
        {previewWithMatch.length > 0 && (
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>
                Pratinjau Data Terbaca ({validStudents.length} siap diimpor dari{' '}
                {previewWithMatch.length} baris)
              </span>
              <button
                type="button"
                onClick={handleAddManualRow}
                className="inline-flex items-center gap-1 text-blue-800 hover:text-blue-900 font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Baris
              </button>
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 font-semibold">
                    <th className="py-2 px-2.5 w-10 text-center">No</th>
                    <th className="py-2 px-2.5 min-w-[170px]">Nama</th>
                    <th className="py-2 px-2.5 min-w-[110px]">NIS</th>
                    <th className="py-2 px-2.5 min-w-[120px]">NISN</th>
                    <th className="py-2 px-2.5 min-w-[150px]">Nama Sekolah</th>
                    <th className="py-2 px-2.5 min-w-[160px]">ALAMAT</th>
                    <th className="py-2 px-2.5 min-w-[85px]">Kelas</th>
                    <th className="py-2 px-2.5 min-w-[65px]">Fase</th>
                    <th className="py-2 px-2.5 min-w-[75px]">Semester</th>
                    <th className="py-2 px-2.5 min-w-[100px]">Tahun</th>
                    <th className="py-2 px-2.5">Status</th>
                    <th className="py-2 px-2.5 w-10 text-center">Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewWithMatch.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/60">
                      <td className="py-1.5 px-2.5 text-center font-mono-num text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) =>
                            handleUpdatePreviewRow(idx, { name: e.target.value.toUpperCase() })
                          }
                          placeholder="Nama Siswa"
                          className="w-full px-2 py-1 text-xs font-medium text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.nis}
                          onChange={(e) => handleUpdatePreviewRow(idx, { nis: e.target.value })}
                          placeholder="NIS"
                          className="w-full px-2 py-1 text-xs font-mono-num text-slate-700 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.nisn}
                          onChange={(e) => handleUpdatePreviewRow(idx, { nisn: e.target.value })}
                          placeholder="NISN"
                          className="w-full px-2 py-1 text-xs font-mono-num text-slate-700 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.namaSekolah ?? school.namaSekolah}
                          onChange={(e) =>
                            handleUpdatePreviewRow(idx, { namaSekolah: e.target.value })
                          }
                          className="w-full px-2 py-1 text-xs text-slate-700 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.alamatSekolah ?? school.alamatSekolah}
                          onChange={(e) =>
                            handleUpdatePreviewRow(idx, { alamatSekolah: e.target.value })
                          }
                          className="w-full px-2 py-1 text-xs text-slate-700 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.kelas}
                          onChange={(e) => handleUpdatePreviewRow(idx, { kelas: e.target.value })}
                          className="w-full px-2 py-1 text-xs font-medium text-slate-800 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.fase ?? school.fase}
                          onChange={(e) => handleUpdatePreviewRow(idx, { fase: e.target.value })}
                          className="w-full px-2 py-1 text-xs text-slate-700 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.semester ?? school.semester}
                          onChange={(e) =>
                            handleUpdatePreviewRow(idx, { semester: e.target.value })
                          }
                          className="w-full px-2 py-1 text-xs text-slate-700 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.tahunPelajaran ?? school.tahunPelajaran}
                          onChange={(e) =>
                            handleUpdatePreviewRow(idx, { tahunPelajaran: e.target.value })
                          }
                          className="w-full px-2 py-1 text-xs font-mono-num text-slate-700 border border-slate-200 rounded focus:outline-none focus:border-blue-700"
                        />
                      </td>
                      <td className="py-1.5 px-2.5 whitespace-nowrap">
                        {!row.name.trim() ? (
                          <span className="text-red-600 font-medium">Nama kosong</span>
                        ) : row.isExisting ? (
                          <span className="text-amber-700 font-medium">
                            {duplicateMode === 'update'
                              ? 'Perbarui'
                              : duplicateMode === 'skip'
                                ? 'Lewati'
                                : 'Tambah Baru'}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">Baru</span>
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemovePreviewRow(idx)}
                          title="Hapus baris"
                          className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {feedback && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {feedback}
            </span>
            <button
              type="button"
              onClick={onGoToLedger}
              className="text-blue-800 underline hover:text-blue-900 self-start sm:self-auto"
            >
              Lihat Daftar &amp; Rekap Siswa
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-between gap-4 pt-1">
          <p className="text-xs text-slate-500">
            {validStudents.length > 0
              ? `${validStudents.length} data siswa siap disimpan ke database.`
              : 'Unggah file Excel, tempel data di atas, atau klik Tambah Baris sebelum menyimpan.'}
          </p>
          <button
            type="button"
            disabled={importing}
            onClick={handleSubmitImport}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {importing
              ? 'Menyimpan ke Database...'
              : validStudents.length > 0
                ? `Import ${validStudents.length} Siswa ke Database`
                : 'Import Siswa ke Database'}
          </button>
        </div>
      </div>
    </div>
  );
}
