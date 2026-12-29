import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileEdit,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Table2,
  Trash2,
  UploadCloud,
  UserPlus,
} from 'lucide-react';
import { getAppName } from '../constants/defaultData';
import { getGoogleAccessToken, requestGoogleSheetsToken } from '../firebaseAuth';
import {
  IDENTITAS_SHEET_TAB,
  ensureIdentitasSheetTab,
  extractSpreadsheetId,
  loadIdentitasFromGoogleSheet,
  syncIdentitasToGoogleSheet,
  upsertIdentitasToGoogleSheet,
} from '../services/googleSheetsDb';
import {
  APPS_SCRIPT_TABS,
  AppsScriptConfig,
  DEFAULT_APPS_SCRIPT_WEB_APP_URL,
  IdentitasAppsScriptRecord,
  buildAppsScriptCode,
  fetchAppsScriptSpreadsheetMeta,
  isValidAppsScriptUrl,
  loadIdentitasFromAppsScript,
  saveIdentitasToAppsScript,
  syncIdentitasToAppsScript,
} from '../utils/appsScriptDatabase';
import { SchoolConfig, Student, Subject } from '../types/sas';
import { printReportDirectly } from '../utils/directPrint';
import {
  AGAMA_OPTIONS,
  IdentitasSiswaMeta,
  JENIS_KELAMIN_OPTIONS,
  STATUS_KELUARGA_OPTIONS,
  createDefaultIdentitasMeta,
  getAllIdentitasMetaMap,
  loadIdentitasMeta,
  mergeRemoteIdentitasMetaMap,
  resizePhotoTo3x4DataUrl,
  saveIdentitasMeta,
} from '../utils/identitasSiswaMeta';
import { KepalaSekolahEditor } from './KepalaSekolahEditor';
import { KotaTanggalEditor } from './KotaTanggalEditor';
import { PrintableIdentitasSiswaSheet } from './PrintableIdentitasSiswaSheet';

interface IdentitasSiswaViewProps {
  students: Student[];
  subjects: Subject[];
  school: SchoolConfig;
  selectedClass: string;
  availableClasses: string[];
  appsScriptConfig?: AppsScriptConfig | null;
  onCreateStudentReport: (studentData: Omit<Student, 'id'>) => Promise<Student>;
  onSaveExistingStudent: (student: Student) => Promise<void>;
  onUpdateKotaTanggal?: (nextKotaTanggal: string) => void;
  onUpdateKepalaSekolah?: (next: { nama: string; nip: string }) => void;
}

type ViewMode = 'edit' | 'preview';

const FONT_SIZE_OPTIONS = [9.5, 10, 10.5, 11, 11.5, 12];

export function IdentitasSiswaView({
  students,
  subjects,
  school,
  selectedClass,
  availableClasses,
  appsScriptConfig = null,
  onCreateStudentReport,
  onSaveExistingStudent,
  onUpdateKotaTanggal,
  onUpdateKepalaSekolah,
}: IdentitasSiswaViewProps) {
  const defaultKelas =
    selectedClass !== 'ALL' ? selectedClass : availableClasses[0] || school.kelas || 'X-1';

  const classStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    const key = selectedClass.trim().toLowerCase();
    return students.filter((s) => (s.kelas || school.kelas || '').trim().toLowerCase() === key);
  }, [students, selectedClass, school.kelas]);

  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    () => classStudents[0]?.id ?? students[0]?.id ?? ''
  );
  const [isNewStudent, setIsNewStudent] = useState<boolean>(students.length === 0);
  const [viewMode, setViewMode] = useState<ViewMode>('edit');

  const activeStudent = useMemo(() => {
    if (isNewStudent) return undefined;
    return (
      students.find((s) => s.id === selectedStudentId) ??
      classStudents[0] ??
      students[0]
    );
  }, [isNewStudent, students, classStudents, selectedStudentId]);

  const [meta, setMeta] = useState<IdentitasSiswaMeta>(() =>
    loadIdentitasMeta(activeStudent, school)
  );
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [fontSize, setFontSize] = useState<number>(11);
  const [showPhotoFrame, setShowPhotoFrame] = useState<boolean>(true);
  const [showQrSignatures, setShowQrSignatures] = useState<boolean>(false);

  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printBlockedHint, setPrintBlockedHint] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const printContainerRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const loadedKeyRef = useRef<string>('');

  // Database Google Sheets / Apps Script state
  const activeDbUrl =
    appsScriptConfig?.webAppUrl && isValidAppsScriptUrl(appsScriptConfig.webAppUrl)
      ? appsScriptConfig.webAppUrl
      : DEFAULT_APPS_SCRIPT_WEB_APP_URL;
  const activeDbSecret = appsScriptConfig?.secretKey ?? '';
  const [dbState, setDbState] = useState<
    'idle' | 'loading' | 'connected' | 'needs_update' | 'error'
  >('idle');
  const [dbBusy, setDbBusy] = useState<'load' | 'sync' | 'create_sheet' | null>(null);
  const [dbCount, setDbCount] = useState<number>(0);
  const [dbTitle, setDbTitle] = useState<string>(appsScriptConfig?.spreadsheetTitle || '');
  const [dbSheetUrl, setDbSheetUrl] = useState<string>(appsScriptConfig?.spreadsheetUrl || '');
  const [dbMessage, setDbMessage] = useState<string | null>(null);
  const [showScriptPanel, setShowScriptPanel] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [confirmCreateSheet, setConfirmCreateSheet] = useState(false);
  const [sheetReadyViaApi, setSheetReadyViaApi] = useState(false);

  const generatedAppsScriptCode = useMemo(
    () =>
      buildAppsScriptCode({
        appName: getAppName(school.appName),
        schoolName: school.namaSekolah,
        secretKey: activeDbSecret,
      }),
    [school.appName, school.namaSekolah, activeDbSecret]
  );

  function buildIdentitasRecord(
    studentId: string,
    targetMeta: IdentitasSiswaMeta
  ): IdentitasAppsScriptRecord {
    return {
      studentId,
      namaLengkap: targetMeta.namaLengkap || '',
      nis: targetMeta.nis || '',
      nisn: targetMeta.nisn || '',
      tempatTanggalLahir: targetMeta.tempatTanggalLahir || '',
      jenisKelamin: targetMeta.jenisKelamin || '',
      agama: targetMeta.agama || '',
      statusDalamKeluarga: targetMeta.statusDalamKeluarga || '',
      anakKe: targetMeta.anakKe || '',
      alamatPesertaDidik: targetMeta.alamatPesertaDidik || '',
      telpPesertaDidik: targetMeta.telpPesertaDidik || '',
      sekolahAsal: targetMeta.sekolahAsal || '',
      diterimaDiKelas: targetMeta.diterimaDiKelas || '',
      diterimaPadaTanggal: targetMeta.diterimaPadaTanggal || '',
      namaAyah: targetMeta.namaAyah || '',
      namaIbu: targetMeta.namaIbu || '',
      alamatOrangTua: targetMeta.alamatOrangTua || '',
      telpOrangTua: targetMeta.telpOrangTua || '',
      pekerjaanAyah: targetMeta.pekerjaanAyah || '',
      pekerjaanIbu: targetMeta.pekerjaanIbu || '',
      namaWali: targetMeta.namaWali || '',
      alamatWali: targetMeta.alamatWali || '',
      telpWali: targetMeta.telpWali || '',
      pekerjaanWali: targetMeta.pekerjaanWali || '',
      kotaTanggal: targetMeta.kotaTanggal || school.kotaTanggal || '',
      fotoDataUrl: targetMeta.fotoDataUrl || '',
      updatedAt: targetMeta.updatedAt || new Date().toISOString(),
    };
  }

  async function resolveSpreadsheetId(): Promise<{
    spreadsheetId: string | null;
    title: string;
    spreadsheetUrl: string;
  }> {
    let url = dbSheetUrl || appsScriptConfig?.spreadsheetUrl || '';
    let title = dbTitle || appsScriptConfig?.spreadsheetTitle || '';
    if (!url && isValidAppsScriptUrl(activeDbUrl)) {
      const discovered = await fetchAppsScriptSpreadsheetMeta({
        webAppUrl: activeDbUrl,
        secretKey: activeDbSecret,
      });
      if (discovered.spreadsheetUrl) {
        url = discovered.spreadsheetUrl;
        setDbSheetUrl(url);
      }
      if (discovered.spreadsheetTitle) {
        title = discovered.spreadsheetTitle;
        setDbTitle(title);
      }
    }
    return {
      spreadsheetId: url ? extractSpreadsheetId(url) : null,
      title: title || 'Database RaporSAS',
      spreadsheetUrl: url,
    };
  }

  function applyLoadedRecords(records: IdentitasAppsScriptRecord[]) {
    const remoteMap: Record<string, Partial<IdentitasSiswaMeta>> = {};
    for (const rec of records) {
      if (!rec?.studentId) continue;
      remoteMap[rec.studentId] = { ...rec };
    }
    mergeRemoteIdentitasMetaMap(remoteMap);
    setDbCount(records.length);
    if (!isNewStudent && activeStudent) {
      setMeta(loadIdentitasMeta(activeStudent, school));
    }
  }

  async function handleConfirmCreateSheet() {
    setConfirmCreateSheet(false);
    setDbBusy('create_sheet');
    setDbMessage(null);
    try {
      const { spreadsheetId } = await resolveSpreadsheetId();
      if (!spreadsheetId) {
        throw new Error(
          'Tidak dapat menemukan file Google Spreadsheet yang terhubung dengan URL Apps Script tersebut.'
        );
      }
      const token = getGoogleAccessToken() || (await requestGoogleSheetsToken());
      const ensured = await ensureIdentitasSheetTab(token, spreadsheetId);
      setDbTitle(ensured.title);
      setDbSheetUrl(ensured.spreadsheetUrl);
      setSheetReadyViaApi(true);

      const loaded = await loadIdentitasFromGoogleSheet(token, spreadsheetId);
      applyLoadedRecords(loaded.identitasReports);
      setDbState('connected');
      setDbMessage(
        ensured.created
          ? `Sheet "${IDENTITAS_SHEET_TAB}" (27 kolom) berhasil dibuat di "${ensured.title}". Data identitas peserta didik kini dapat langsung disimpan dan dimuat.`
          : `Sheet "${IDENTITAS_SHEET_TAB}" sudah tersedia di "${ensured.title}" (${loaded.identitasReports.length} record).`
      );
    } catch (err) {
      setDbState('error');
      setDbMessage(
        err instanceof Error
          ? err.message
          : 'Gagal menambahkan sheet Identitas Peserta Didik ke Google Spreadsheet.'
      );
    } finally {
      setDbBusy(null);
    }
  }

  async function handleLoadFromDatabase(silent = false) {
    if (!isValidAppsScriptUrl(activeDbUrl)) return;
    setDbBusy('load');
    if (!silent) {
      setDbState('loading');
      setDbMessage(null);
    }
    try {
      const res = await loadIdentitasFromAppsScript({
        webAppUrl: activeDbUrl,
        secretKey: activeDbSecret,
      });
      if (res.needsScriptUpdate) {
        const metaInfo = await resolveSpreadsheetId();
        const existingToken = getGoogleAccessToken();
        if (existingToken && metaInfo.spreadsheetId) {
          const direct = await loadIdentitasFromGoogleSheet(
            existingToken,
            metaInfo.spreadsheetId
          );
          if (direct.exists) {
            setDbTitle(direct.title);
            setDbSheetUrl(direct.spreadsheetUrl);
            setSheetReadyViaApi(true);
            applyLoadedRecords(direct.identitasReports);
            setDbState('connected');
            setDbMessage(
              silent
                ? null
                : `Berhasil memuat ${direct.identitasReports.length} data dari sheet "${IDENTITAS_SHEET_TAB}".`
            );
            return;
          }
        }
        setDbState('needs_update');
        setDbMessage(
          `Terhubung ke "${metaInfo.title}". Klik "Buat Sheet ${IDENTITAS_SHEET_TAB}" untuk menambahkan sheet langsung ke spreadsheet Anda, atau perbarui Code.gs ke versi ${APPS_SCRIPT_TABS.length} tab.`
        );
        return;
      }
      if (res.spreadsheetTitle) setDbTitle(res.spreadsheetTitle);
      if (res.spreadsheetUrl) setDbSheetUrl(res.spreadsheetUrl);
      applyLoadedRecords(res.identitasReports);
      setDbState('connected');
      setDbMessage(
        silent
          ? null
          : `Berhasil memuat ${res.identitasReports.length} data Identitas Peserta Didik dari Google Sheets.`
      );
    } catch (err) {
      setDbState('error');
      setDbMessage(
        err instanceof Error
          ? err.message
          : 'Gagal membaca database Identitas Peserta Didik dari Apps Script.'
      );
    } finally {
      setDbBusy(null);
    }
  }

  async function handleSyncAllLocalToDatabase() {
    if (!isValidAppsScriptUrl(activeDbUrl)) return;
    setDbBusy('sync');
    setDbMessage(null);
    try {
      const localMap = getAllIdentitasMetaMap();
      const records: IdentitasAppsScriptRecord[] = Object.entries(localMap).map(([sid, m]) =>
        buildIdentitasRecord(sid, m)
      );
      if (records.length === 0 && !isNewStudent && activeStudent?.id) {
        records.push(buildIdentitasRecord(activeStudent.id, meta));
      }
      const res = await syncIdentitasToAppsScript(
        { webAppUrl: activeDbUrl, secretKey: activeDbSecret },
        records
      );
      if (res.needsScriptUpdate) {
        const metaInfo = await resolveSpreadsheetId();
        const token = getGoogleAccessToken();
        if (token && metaInfo.spreadsheetId) {
          const direct = await syncIdentitasToGoogleSheet(
            token,
            metaInfo.spreadsheetId,
            records
          );
          setDbTitle(direct.title);
          setDbSheetUrl(direct.spreadsheetUrl);
          setSheetReadyViaApi(true);
          setDbCount(direct.count);
          setDbState('connected');
          setDbMessage(
            `${direct.count} data berhasil disinkronkan langsung ke sheet "${IDENTITAS_SHEET_TAB}" di "${direct.title}".`
          );
          return;
        }
        setDbState('needs_update');
        setConfirmCreateSheet(true);
        setDbMessage(
          `Sheet "${IDENTITAS_SHEET_TAB}" belum aktif di Apps Script. Klik "Buat Sheet ${IDENTITAS_SHEET_TAB}" untuk menambahkannya langsung ke "${metaInfo.title}".`
        );
        return;
      }
      if (res.spreadsheetTitle) setDbTitle(res.spreadsheetTitle);
      if (res.spreadsheetUrl) setDbSheetUrl(res.spreadsheetUrl);
      setDbCount(res.count ?? records.length);
      setDbState('connected');
      setDbMessage(
        `${res.count ?? records.length} data Identitas Peserta Didik berhasil disinkronkan ke Google Sheets.`
      );
    } catch (err) {
      setDbState('error');
      setDbMessage(
        err instanceof Error
          ? err.message
          : 'Gagal menyinkronkan data Identitas Peserta Didik ke Google Sheets.'
      );
    } finally {
      setDbBusy(null);
    }
  }

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(generatedAppsScriptCode);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2200);
      setDbMessage(
        `Kode Apps Script (${APPS_SCRIPT_TABS.length} tab termasuk "${IDENTITAS_SHEET_TAB}") berhasil disalin.`
      );
    } catch {
      setDbMessage('Gagal menyalin otomatis. Gunakan tombol "Unduh Code.gs".');
    }
  }

  function handleDownloadScript() {
    const blob = new Blob([generatedAppsScriptCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Code_RaporSAS_${APPS_SCRIPT_TABS.length}Tab.gs`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setDbMessage(
      `File Code.gs (${APPS_SCRIPT_TABS.length} tab termasuk ${IDENTITAS_SHEET_TAB}) berhasil diunduh.`
    );
  }

  const initialLoadRef = useRef(false);
  useEffect(() => {
    if (initialLoadRef.current) return;
    initialLoadRef.current = true;
    void handleLoadFromDatabase(true);
  }, []);

  useEffect(() => {
    const nextKey = isNewStudent ? '__NEW__' : activeStudent?.id ?? '__EMPTY__';
    if (loadedKeyRef.current === nextKey) return;
    loadedKeyRef.current = nextKey;

    if (isNewStudent) {
      setMeta({
        ...createDefaultIdentitasMeta(undefined, school),
        diterimaDiKelas: defaultKelas,
      });
      return;
    }

    if (activeStudent) {
      setMeta(loadIdentitasMeta(activeStudent, school));
    }
  }, [isNewStudent, activeStudent, school, defaultKelas]);

  function updateField<K extends keyof IdentitasSiswaMeta>(key: K, value: IdentitasSiswaMeta[K]) {
    setMeta((prev) => ({ ...prev, [key]: value }));
  }

  function handleSelectExistingStudent(id: string) {
    setIsNewStudent(false);
    setSelectedStudentId(id);
    setNotice(null);
    setErrorMsg(null);
  }

  function handleStartNewStudent() {
    setIsNewStudent(true);
    setSelectedStudentId('');
    setViewMode('edit');
    setNotice(null);
    setErrorMsg(null);
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingPhoto(true);
    setErrorMsg(null);
    try {
      const dataUrl = await resizePhotoTo3x4DataUrl(file);
      updateField('fotoDataUrl', dataUrl);
      setNotice('Pas foto 3×4 berhasil dimuat. Klik "Simpan Data" agar tersimpan.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses file foto.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSaveAll() {
    const cleanName = meta.namaLengkap.trim();
    if (!cleanName) {
      setErrorMsg('Nama Lengkap Peserta Didik wajib diisi sebelum menyimpan.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      let targetStudentId = activeStudent?.id ?? '';

      if (isNewStudent || !activeStudent) {
        const created = await onCreateStudentReport({
          name: cleanName,
          nis: meta.nis.trim(),
          nisn: meta.nisn.trim(),
          kelas: meta.diterimaDiKelas.trim() || defaultKelas,
          namaSekolah: school.namaSekolah,
          alamatSekolah: school.alamatSekolah,
          fase: school.fase || 'E',
          semester: school.semester || '1',
          tahunPelajaran: school.tahunPelajaran,
          scores: {},
          enrolledSubjectIds: subjects.map((s) => s.id),
          attendance: { sakit: 0, izin: 0, tanpaKeterangan: 0 },
          catatan: '',
        });
        targetStudentId = created.id;
        setIsNewStudent(false);
        setSelectedStudentId(created.id);
        loadedKeyRef.current = created.id;
      } else {
        const needsStudentSync =
          activeStudent.name !== cleanName ||
          (activeStudent.nis ?? '') !== meta.nis.trim() ||
          (activeStudent.nisn ?? '') !== meta.nisn.trim();
        if (needsStudentSync) {
          await onSaveExistingStudent({
            ...activeStudent,
            name: cleanName,
            nis: meta.nis.trim(),
            nisn: meta.nisn.trim(),
          });
        }
      }

      const savedMeta: IdentitasSiswaMeta = {
        ...meta,
        namaLengkap: cleanName,
        nis: meta.nis.trim(),
        nisn: meta.nisn.trim(),
        updatedAt: new Date().toISOString(),
      };
      saveIdentitasMeta(targetStudentId, savedMeta);
      setMeta(savedMeta);

      let sheetNote = '';
      if (isValidAppsScriptUrl(activeDbUrl)) {
        const recordPayload = buildIdentitasRecord(targetStudentId, savedMeta);
        try {
          const pushRes = await saveIdentitasToAppsScript(
            { webAppUrl: activeDbUrl, secretKey: activeDbSecret },
            recordPayload
          );
          if (pushRes.needsScriptUpdate) {
            const existingToken = getGoogleAccessToken();
            const metaInfo = await resolveSpreadsheetId();
            if (existingToken && metaInfo.spreadsheetId && sheetReadyViaApi) {
              const direct = await upsertIdentitasToGoogleSheet(
                existingToken,
                metaInfo.spreadsheetId,
                recordPayload
              );
              setDbState('connected');
              setDbTitle(direct.title);
              setDbSheetUrl(direct.spreadsheetUrl);
              setDbCount(direct.count);
              sheetNote = ` dan tersimpan langsung ke sheet "${IDENTITAS_SHEET_TAB}" di Google Sheets.`;
            } else {
              setDbState('needs_update');
              sheetNote = ` (Tersimpan di perangkat — klik "Buat Sheet ${IDENTITAS_SHEET_TAB}" atau perbarui Code.gs ${APPS_SCRIPT_TABS.length} tab untuk menyimpan ke Google Sheets.)`;
            }
          } else if (pushRes.ok) {
            setDbState('connected');
            if (pushRes.spreadsheetTitle) setDbTitle(pushRes.spreadsheetTitle);
            if (pushRes.spreadsheetUrl) setDbSheetUrl(pushRes.spreadsheetUrl);
            sheetNote = ` dan tersimpan ke tab "${IDENTITAS_SHEET_TAB}" di Google Sheets.`;
          }
        } catch (syncErr) {
          setDbState('error');
          const errText = syncErr instanceof Error ? syncErr.message : 'gagal terhubung';
          sheetNote = ` (Tersimpan di perangkat, sinkron Google Sheets tertunda: ${errText})`;
        }
      }

      setNotice(`Identitas peserta didik "${cleanName}" berhasil disimpan${sheetNote}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan identitas peserta didik.');
    } finally {
      setSaving(false);
    }
  }

  function handleResetFromStudent() {
    setMeta(createDefaultIdentitasMeta(isNewStudent ? undefined : activeStudent, school));
    setNotice('Isian dikosongkan ke data dasar siswa.');
  }

  function handlePrintNow() {
    const container = printContainerRef.current;
    if (!container) {
      setErrorMsg('Lembar cetak belum siap. Silakan coba lagi.');
      return;
    }

    setErrorMsg(null);
    setNotice(null);
    setPrintBlockedHint(false);
    setPrinting(true);
    setViewMode('preview');

    const failSafeTimer = window.setTimeout(() => {
      setPrinting(false);
    }, 3000);

    // Must run synchronously inside the click gesture so browsers allow window.print().
    printReportDirectly({
      container,
      title: `Identitas Peserta Didik - ${meta.namaLengkap || 'Siswa'}`,
      paperSize,
      onStarted: () => {
        window.clearTimeout(failSafeTimer);
        setPrinting(false);
        setPrintBlockedHint(false);
      },
      onBlocked: () => {
        window.clearTimeout(failSafeTimer);
        setPrinting(false);
        setPrintBlockedHint(true);
      },
    });
  }

  async function handleExportPdf() {
    setExportingPdf(true);
    setErrorMsg(null);
    try {
      const { exportIdentitasSiswaPdf } = await import('../utils/identitasPdfExport');
      await exportIdentitasSiswaPdf({
        meta,
        school,
        paperSize,
        fontSize,
        showPhotoFrame,
        showQrSignatures,
      });
      setNotice(`PDF Identitas Peserta Didik (${paperSize}) berhasil diunduh.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? `Gagal mengunduh PDF: ${err.message}` : 'Gagal mengunduh PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  const pageWidthMm = paperSize === 'F4' ? '215mm' : '210mm';
  const pageHeightMm = paperSize === 'F4' ? '330mm' : '297mm';

  return (
    <div className="space-y-4 print:space-y-0">
      <style data-direct-print-skip="true">{`
        @media print {
          @page {
            size: ${pageWidthMm} ${pageHeightMm};
            margin: 0;
          }
          .identitas-print-desk .report-sheet {
            width: ${pageWidthMm} !important;
            min-height: ${pageHeightMm} !important;
          }
        }
      `}</style>
      {/* Top Action Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <select
              value={isNewStudent ? '__NEW__' : activeStudent?.id ?? ''}
              onChange={(e) => {
                if (e.target.value === '__NEW__') {
                  handleStartNewStudent();
                } else {
                  handleSelectExistingStudent(e.target.value);
                }
              }}
              aria-label="Pilih Siswa untuk Identitas Peserta Didik"
              className="px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-700 min-w-[230px]"
            >
              <option value="__NEW__">+ Tambah Siswa Baru</option>
              {classStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.kelas || school.kelas} · {s.nis || '-'})
                </option>
              ))}
              {selectedClass !== 'ALL' &&
                students
                  .filter((s) => !classStudents.some((cs) => cs.id === s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.kelas || '-'} · {s.nis || '-'})
                    </option>
                  ))}
            </select>

            <button
              type="button"
              onClick={handleStartNewStudent}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-blue-800" />
              Siswa Baru
            </button>

            <div className="inline-flex p-0.5 bg-slate-100 border border-slate-200 rounded-md">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileEdit className="w-3.5 h-3.5 text-blue-800" />
                Input &amp; Edit
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5 text-blue-800" />
                Pratinjau Cetak
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {saving ? 'Menyimpan...' : 'Simpan Data'}
            </button>
            <button
              type="button"
              onClick={handlePrintNow}
              disabled={printing || exportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {printing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              {printing ? 'Menyiapkan Cetak...' : 'Cetak'}
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Unduh PDF
            </button>
          </div>
        </div>

        {/* Print Options Row */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-700">
          <label className="inline-flex items-center gap-1.5">
            <span>Kertas:</span>
            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value === 'F4' ? 'F4' : 'A4')}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs font-medium"
            >
              <option value="A4">A4 (210 × 297 mm)</option>
              <option value="F4">F4 (215 × 330 mm)</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5">
            <span>Huruf:</span>
            <select
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value) || 11)}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs font-medium"
            >
              {FONT_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} pt
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showPhotoFrame}
              onChange={(e) => setShowPhotoFrame(e.target.checked)}
              className="accent-blue-800"
            />
            Kotak Foto 3×4
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showQrSignatures}
              onChange={(e) => setShowQrSignatures(e.target.checked)}
              className="accent-blue-800"
            />
            QR Tanda Tangan
          </label>

          {onUpdateKotaTanggal ? (
            <KotaTanggalEditor
              value={meta.kotaTanggal || school.kotaTanggal}
              onSave={(next) => {
                updateField('kotaTanggal', next);
                onUpdateKotaTanggal(next);
              }}
              compact
            />
          ) : null}

          {onUpdateKepalaSekolah ? (
            <KepalaSekolahEditor
              nama={school.kepalaSekolahNama}
              nip={school.kepalaSekolahNip}
              onSave={onUpdateKepalaSekolah}
              compact
            />
          ) : (
            <span>
              Kepala Sekolah:{' '}
              <strong className="text-slate-900">{school.kepalaSekolahNama || '-'}</strong>
            </span>
          )}
        </div>

        {notice && (
          <div className="p-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
            {errorMsg}
          </div>
        )}
        {printBlockedHint && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
            <span>
              Jendela pratinjau ini membatasi dialog cetak langsung. Klik{' '}
              <strong>Buka di Tab Baru</strong> untuk langsung mencetak, tekan{' '}
              <strong>Ctrl + P / Cmd + P</strong>, atau gunakan <strong>Unduh PDF</strong>.
            </span>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleExportPdf()}
                disabled={exportingPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-900 bg-white border border-blue-200 rounded-md hover:bg-blue-50 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh PDF
              </button>
              <a
                href={typeof window !== 'undefined' ? window.location.href : '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka di Tab Baru
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Database Google Sheets (Apps Script) Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Database className="w-4 h-4 text-blue-800 shrink-0" />
              <span className="text-xs font-semibold text-slate-900">
                Database {IDENTITAS_SHEET_TAB} (Google Apps Script)
              </span>
              {dbState === 'connected' && (
                <span className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                  Sheet Aktif · {dbCount} record
                </span>
              )}
              {dbState === 'needs_update' && (
                <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                  Perlu Buat Sheet / Update Code.gs ({APPS_SCRIPT_TABS.length} Tab)
                </span>
              )}
              {dbState === 'loading' && (
                <span className="text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                  Menghubungkan...
                </span>
              )}
              {dbState === 'error' && (
                <span className="text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                  Koneksi Tertunda
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 truncate font-mono-num">
              {dbTitle ? `${dbTitle} · ` : ''}
              {activeDbUrl}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={Boolean(dbBusy)}
              onClick={() => setConfirmCreateSheet(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Table2 className="w-3.5 h-3.5" />
              {dbBusy === 'create_sheet' ? 'Membuat Sheet...' : `Buat Sheet ${IDENTITAS_SHEET_TAB}`}
            </button>
            <button
              type="button"
              disabled={Boolean(dbBusy)}
              onClick={() => void handleLoadFromDatabase(false)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dbBusy === 'load' ? 'animate-spin' : ''}`} />
              Muat dari Database
            </button>
            <button
              type="button"
              disabled={Boolean(dbBusy)}
              onClick={() => void handleSyncAllLocalToDatabase()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              {dbBusy === 'sync' ? 'Menyinkronkan...' : 'Sinkron Semua Identitas'}
            </button>
            {dbSheetUrl && (
              <a
                href={dbSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Spreadsheet
              </a>
            )}
            <button
              type="button"
              onClick={() => setShowScriptPanel((p) => !p)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap cursor-pointer"
            >
              {showScriptPanel
                ? `Tutup Kode ${APPS_SCRIPT_TABS.length} Tab`
                : `Kode Script ${APPS_SCRIPT_TABS.length} Tab`}
            </button>
          </div>
        </div>

        {confirmCreateSheet && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-white text-slate-900 border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4">
              <h4 className="text-sm font-semibold text-slate-900">
                Tambahkan Sheet &ldquo;{IDENTITAS_SHEET_TAB}&rdquo;?
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Aplikasi akan menambahkan tab baru bernama <strong>{IDENTITAS_SHEET_TAB}</strong>{' '}
                (27 kolom lengkap: Data Pribadi No. 1–10, Penerimaan Sekolah, Data Orang Tua, Data
                Wali, Kota/Tanggal, dan Pas Foto 3×4) ke Google Spreadsheet{' '}
                <strong>{dbTitle || 'Database RaporSAS'}</strong> dengan izin akun Google Anda.
                Data di tab lain tidak akan diubah atau dihapus.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmCreateSheet(false)}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmCreateSheet()}
                  className="px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                >
                  Ya, Buat Sheet
                </button>
              </div>
            </div>
          </div>
        )}

        {dbMessage && (
          <div
            className={`p-2.5 text-xs rounded-md border ${
              dbState === 'connected'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : dbState === 'needs_update'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {dbMessage}
          </div>
        )}

        {(showScriptPanel || dbState === 'needs_update') && (
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-700 leading-relaxed">
                Untuk mengaktifkan tab <strong>{IDENTITAS_SHEET_TAB}</strong> langsung melalui Apps
                Script (tanpa OAuth tambahan), salin kode {APPS_SCRIPT_TABS.length} tab di bawah,
                tempel di <strong>Ekstensi → Apps Script</strong>, jalankan{' '}
                <strong>setupDatabase</strong>, lalu <strong>Deploy → Kelola deployment → Edit →
                Versi baru → Deploy</strong>.
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyScript()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedScript ? 'Disalin' : `Salin Code.gs (${APPS_SCRIPT_TABS.length} Tab)`}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadScript}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Code.gs
                </button>
              </div>
            </div>
            {showScriptPanel && (
              <pre className="max-h-56 overflow-auto p-3 rounded-md bg-slate-950 text-slate-100 text-[11px] leading-relaxed font-mono-num">
                {generatedAppsScriptCode}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* EDIT MODE */}
      {viewMode === 'edit' && (
        <div className="no-print space-y-5">
          {/* 1. Data Pribadi (No. 1-10) + Pas Foto 3x4 */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-5">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  1–10. Data Pribadi Peserta Didik
                </h2>
                <button
                  type="button"
                  onClick={handleResetFromStudent}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Isian
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1 sm:col-span-2 lg:col-span-2">
                  <span className="font-medium text-slate-700">
                    1. Nama Lengkap Peserta Didik *
                  </span>
                  <input
                    type="text"
                    value={meta.namaLengkap}
                    onChange={(e) => updateField('namaLengkap', e.target.value)}
                    placeholder="Contoh: FLOREAN FEBYOLA ARISANDI"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md uppercase focus:outline-none focus:border-blue-700"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">2a. Nomor Induk (NIS)</span>
                  <input
                    type="text"
                    value={meta.nis}
                    onChange={(e) => updateField('nis', e.target.value)}
                    placeholder="13154"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">2b. NISN</span>
                  <input
                    type="text"
                    value={meta.nisn}
                    onChange={(e) => updateField('nisn', e.target.value)}
                    placeholder="0097890979"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">3. Tempat, Tanggal Lahir</span>
                  <input
                    type="text"
                    value={meta.tempatTanggalLahir}
                    onChange={(e) => updateField('tempatTanggalLahir', e.target.value)}
                    placeholder="Contoh: PASURUAN, 12 Februari 2009"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">4. Jenis Kelamin</span>
                  <select
                    value={meta.jenisKelamin}
                    onChange={(e) => updateField('jenisKelamin', e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    <option value="">-- Pilih --</option>
                    {JENIS_KELAMIN_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">5. Agama</span>
                  <select
                    value={meta.agama}
                    onChange={(e) => updateField('agama', e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    <option value="">-- Pilih --</option>
                    {AGAMA_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">6. Status dalam Keluarga</span>
                  <select
                    value={meta.statusDalamKeluarga}
                    onChange={(e) => updateField('statusDalamKeluarga', e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-700"
                  >
                    <option value="">-- Pilih --</option>
                    {STATUS_KELUARGA_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">7. Anak ke</span>
                  <input
                    type="text"
                    value={meta.anakKe}
                    onChange={(e) => updateField('anakKe', e.target.value)}
                    placeholder="Contoh: 2"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">8. Alamat Peserta Didik</span>
                  <textarea
                    rows={2}
                    value={meta.alamatPesertaDidik}
                    onChange={(e) => updateField('alamatPesertaDidik', e.target.value)}
                    placeholder="Alamat lengkap tempat tinggal peserta didik"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">9. Nomor Telepon Rumah / HP</span>
                  <input
                    type="text"
                    value={meta.telpPesertaDidik}
                    onChange={(e) => updateField('telpPesertaDidik', e.target.value)}
                    placeholder="083848842259"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">10. Sekolah Asal</span>
                  <input
                    type="text"
                    value={meta.sekolahAsal}
                    onChange={(e) => updateField('sekolahAsal', e.target.value)}
                    placeholder="Contoh: UPT SMP NEGERI 3 PASURUAN"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>
              </div>
            </div>

            {/* Pas Foto 3x4 Upload Panel */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col items-center gap-3">
              <h2 className="text-sm font-semibold text-slate-900 self-start">Pas Foto 3×4</h2>
              <div className="w-[132px] h-[176px] border border-slate-300 rounded-md overflow-hidden bg-slate-50 flex items-center justify-center">
                {meta.fotoDataUrl ? (
                  <img
                    src={meta.fotoDataUrl}
                    alt={`Pas foto ${meta.namaLengkap || 'peserta didik'}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs text-slate-400 text-center px-3">
                    Belum ada foto
                    <br />
                    (Rasio 3 × 4)
                  </span>
                )}
              </div>

              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handlePhotoUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => photoInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                {uploadingPhoto ? 'Memproses...' : meta.fotoDataUrl ? 'Ganti Foto' : 'Unggah Foto'}
              </button>
              {meta.fotoDataUrl && (
                <button
                  type="button"
                  onClick={() => updateField('fotoDataUrl', '')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Foto
                </button>
              )}
              <p className="text-[11px] text-slate-500 text-center leading-snug">
                Foto otomatis disesuaikan ke ukuran 3×4 cm dan tercetak berwarna.
              </p>
            </div>
          </div>

          {/* 2. Diterima di Sekolah Ini (No. 11-12) */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              11–12. Diterima di Sekolah Ini
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700">12a. Di kelas</span>
                <input
                  type="text"
                  value={meta.diterimaDiKelas}
                  onChange={(e) => updateField('diterimaDiKelas', e.target.value)}
                  placeholder="Contoh: X-7"
                  className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">12b. Pada tanggal</span>
                <input
                  type="text"
                  value={meta.diterimaPadaTanggal}
                  onChange={(e) => updateField('diterimaPadaTanggal', e.target.value)}
                  placeholder="Contoh: 15 Juli 2024"
                  className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Kota &amp; Tanggal Pengesahan</span>
                <input
                  type="text"
                  value={meta.kotaTanggal}
                  onChange={(e) => updateField('kotaTanggal', e.target.value)}
                  placeholder="Contoh: Pasuruan, 15 Juli 2024"
                  className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                />
              </label>
            </div>
          </div>

          {/* 3. Data Orang Tua (No. 13-15) & Data Wali (No. 16-18) */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">13–15. Data Orang Tua</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">13a. Nama Ayah</span>
                  <input
                    type="text"
                    value={meta.namaAyah}
                    onChange={(e) => updateField('namaAyah', e.target.value)}
                    placeholder="Contoh: SUPANDI"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md uppercase focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">13b. Nama Ibu</span>
                  <input
                    type="text"
                    value={meta.namaIbu}
                    onChange={(e) => updateField('namaIbu', e.target.value)}
                    placeholder="Contoh: NUNUK NDARI ARIYANTI"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md uppercase focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">14a. Alamat Orang Tua</span>
                  <textarea
                    rows={2}
                    value={meta.alamatOrangTua}
                    onChange={(e) => updateField('alamatOrangTua', e.target.value)}
                    placeholder="Alamat lengkap orang tua"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">
                    14b. Nomor Telepon Rumah Orang Tua
                  </span>
                  <input
                    type="text"
                    value={meta.telpOrangTua}
                    onChange={(e) => updateField('telpOrangTua', e.target.value)}
                    placeholder="Nomor telepon / HP orang tua"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">15a. Pekerjaan Ayah</span>
                  <input
                    type="text"
                    value={meta.pekerjaanAyah}
                    onChange={(e) => updateField('pekerjaanAyah', e.target.value)}
                    placeholder="Contoh: Karyawan Swasta"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">15b. Pekerjaan Ibu</span>
                  <input
                    type="text"
                    value={meta.pekerjaanIbu}
                    onChange={(e) => updateField('pekerjaanIbu', e.target.value)}
                    placeholder="Contoh: Wiraswasta"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                16–18. Data Wali Peserta Didik
              </h2>
              <div className="grid grid-cols-1 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">16. Nama Wali Siswa</span>
                  <input
                    type="text"
                    value={meta.namaWali}
                    onChange={(e) => updateField('namaWali', e.target.value)}
                    placeholder="Kosongkan bila tinggal bersama orang tua"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md uppercase focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">
                    17a. Alamat Wali Peserta Didik
                  </span>
                  <textarea
                    rows={2}
                    value={meta.alamatWali}
                    onChange={(e) => updateField('alamatWali', e.target.value)}
                    placeholder="Alamat lengkap wali peserta didik"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">
                    17b. Nomor Telepon Rumah Wali
                  </span>
                  <input
                    type="text"
                    value={meta.telpWali}
                    onChange={(e) => updateField('telpWali', e.target.value)}
                    placeholder="Nomor telepon / HP wali"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-num focus:outline-none focus:border-blue-700"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">
                    18. Pekerjaan Wali Peserta Didik
                  </span>
                  <input
                    type="text"
                    value={meta.pekerjaanWali}
                    onChange={(e) => updateField('pekerjaanWali', e.target.value)}
                    placeholder="Pekerjaan wali peserta didik"
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PREVIEW / PRINT DESK */}
      <div
        ref={printContainerRef}
        className={`${
          viewMode === 'preview' ? 'block' : 'hidden print:block'
        } identitas-print-desk print-only-container print-preview-desk bg-slate-200/75 p-4 sm:p-8 rounded-lg overflow-x-auto print:overflow-visible print:bg-transparent print:p-0`}
      >
        <PrintableIdentitasSiswaSheet
          meta={meta}
          school={school}
          paperSize={paperSize}
          fontSize={fontSize}
          showPhotoFrame={showPhotoFrame}
          showQrSignatures={showQrSignatures}
        />
      </div>
    </div>
  );
}
