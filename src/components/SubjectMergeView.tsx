import { useMemo, useState } from 'react';
import { CheckCircle2, ClipboardPaste, Plus, Trash2 } from 'lucide-react';
import { SchoolConfig, Student, Subject } from '../types/sas';
import {
  calculateClassSubjectAverage,
  calculateStudentOverallWithKkm,
  calculateSubjectAverage,
  formatScore,
} from '../utils/calculations';

interface SubjectMergeViewProps {
  students: Student[];
  subjects: Subject[];
  school: SchoolConfig;
  selectedClass: string;
  availableClasses: string[];
  onSelectClass: (className: string) => void;
  onUpdateStudents: (updatedStudents: Student[]) => void;
}

export function SubjectMergeView({
  students,
  subjects,
  school,
  selectedClass,
  availableClasses,
  onSelectClass,
  onUpdateStudents,
}: SubjectMergeViewProps) {
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(subjects[0]?.id ?? '');
  const [mergeSubTab, setMergeSubTab] = useState<'grid' | 'paste'>('grid');

  // Paste / Import states
  const [pasteText, setPasteText] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('append');
  const [pasteSuccessMsg, setPasteSuccessMsg] = useState<string | null>(null);

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0];

  const classStudents = useMemo(() => {
    if (selectedClass === 'ALL') return students;
    return students.filter((s) => (s.kelas || school.kelas || '').trim() === selectedClass);
  }, [students, selectedClass, school.kelas]);

  const maxSlots = useMemo(() => {
    if (!activeSubject) return 2;
    let max = 1;
    for (const st of classStudents) {
      const len = st.scores[activeSubject.id]?.length ?? 0;
      if (len > max) max = len;
    }
    return Math.max(max, 2);
  }, [classStudents, activeSubject]);

  const classSubjAvg = useMemo(() => {
    if (!activeSubject) return null;
    return calculateClassSubjectAverage(classStudents, activeSubject.id);
  }, [classStudents, activeSubject]);

  function updateCell(studentId: string, slotIdx: number, raw: string) {
    if (!activeSubject) return;
    const normalized = raw.replace(',', '.').trim();
    const updated = students.map((s) => {
      if (s.id !== studentId) return s;
      const arr = [...(s.scores[activeSubject.id] ?? [])];
      if (normalized === '') {
        arr[slotIdx] = Number.NaN;
      } else {
        const num = Number(normalized);
        if (!Number.isNaN(num)) {
          arr[slotIdx] = Math.max(0, Math.min(100, num));
        }
      }
      // Trim trailing NaN slots cleanly if empty at end
      while (arr.length > 0 && Number.isNaN(arr[arr.length - 1])) {
        arr.pop();
      }
      return {
        ...s,
        scores: {
          ...s.scores,
          [activeSubject.id]: arr,
        },
      };
    });
    onUpdateStudents(updated);
  }

  function addColumnToAll() {
    if (!activeSubject) return;
    const targetIds = new Set(classStudents.map((s) => s.id));
    const targetLen = maxSlots + 1;
    const updated = students.map((s) => {
      if (!targetIds.has(s.id)) return s;
      const arr = [...(s.scores[activeSubject.id] ?? [])];
      while (arr.length < targetLen) {
        arr.push(Number.NaN);
      }
      return {
        ...s,
        scores: {
          ...s.scores,
          [activeSubject.id]: arr,
        },
      };
    });
    onUpdateStudents(updated);
  }

  function removeLastColumnFromAll() {
    if (!activeSubject || maxSlots <= 1) return;
    const targetIds = new Set(classStudents.map((s) => s.id));
    const updated = students.map((s) => {
      if (!targetIds.has(s.id)) return s;
      const arr = [...(s.scores[activeSubject.id] ?? [])];
      if (arr.length >= maxSlots) {
        arr.splice(maxSlots - 1, 1);
      }
      return {
        ...s,
        scores: {
          ...s.scores,
          [activeSubject.id]: arr,
        },
      };
    });
    onUpdateStudents(updated);
  }

  // Parse pasted Excel/CSV lines: "NIS_OR_NAMA \t Nilai1 \t Nilai2 ..."
  const parsedPastePreview = useMemo(() => {
    if (!pasteText.trim()) return [];
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    return lines.map((line) => {
      const cols = line.includes('\t')
        ? line.split('\t')
        : line.includes(';')
          ? line.split(';')
          : line.split(',');

      const identifier = (cols[0] ?? '').trim();
      const scoreCols = cols
        .slice(1)
        .map((c) => Number(c.trim().replace(',', '.')))
        .filter((n) => !Number.isNaN(n) && Number.isFinite(n));

      const matched = classStudents.find(
        (s) =>
          s.nis.toLowerCase() === identifier.toLowerCase() ||
          s.nisn.toLowerCase() === identifier.toLowerCase() ||
          s.name.toLowerCase() === identifier.toLowerCase() ||
          s.name.toLowerCase().includes(identifier.toLowerCase())
      );

      return {
        identifier,
        scores: scoreCols,
        matchedStudent: matched ?? null,
      };
    });
  }, [pasteText, classStudents]);

  function applyPastedScores() {
    if (!activeSubject) return;
    const validMatches = parsedPastePreview.filter(
      (p) => p.matchedStudent !== null && p.scores.length > 0
    );
    if (validMatches.length === 0) return;

    const matchMap = new Map<string, number[]>();
    for (const item of validMatches) {
      if (item.matchedStudent) {
        matchMap.set(item.matchedStudent.id, item.scores);
      }
    }

    const updated = students.map((s) => {
      const incoming = matchMap.get(s.id);
      if (!incoming) return s;
      const existing = (s.scores[activeSubject.id] ?? []).filter(
        (n) => !Number.isNaN(n) && Number.isFinite(n)
      );
      const merged = importMode === 'replace' ? incoming : [...existing, ...incoming];
      return {
        ...s,
        scores: {
          ...s.scores,
          [activeSubject.id]: merged,
        },
      };
    });

    onUpdateStudents(updated);
    setPasteSuccessMsg(
      `Berhasil menggabungkan nilai ${activeSubject.name} untuk ${validMatches.length} siswa.`
    );
    setPasteText('');
  }

  if (!activeSubject) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
        Belum ada mata pelajaran. Tambahkan mata pelajaran di Pengaturan Sekolah &amp; Mapel.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Subject & Class Selector & Mode Switch */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
          <select
            value={selectedClass}
            onChange={(e) => {
              onSelectClass(e.target.value);
              setPasteSuccessMsg(null);
            }}
            aria-label="Filter Kelas"
            className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
          >
            <option value="ALL">Semua Kelas</option>
            {availableClasses.map((cls) => (
              <option key={cls} value={cls}>
                Kelas {cls}
              </option>
            ))}
          </select>

          <select
            id="merge-subject-select"
            value={activeSubject.id}
            onChange={(e) => {
              setSelectedSubjectId(e.target.value);
              setPasteSuccessMsg(null);
            }}
            className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-700 min-w-[260px]"
          >
            {subjects.map((subj, idx) => (
              <option key={subj.id} value={subj.id}>
                {idx + 1}. {subj.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500 font-mono-num">
            Rerata Mapel: <strong className="text-slate-900">{formatScore(classSubjAvg)}</strong>
          </span>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 rounded-md self-start">
          <button
            type="button"
            onClick={() => setMergeSubTab('grid')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              mergeSubTab === 'grid'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tabel Gabung Nilai Mapel
          </button>
          <button
            type="button"
            onClick={() => setMergeSubTab('paste')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              mergeSubTab === 'paste'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tempel dari Excel / CSV
          </button>
        </div>
      </div>

      {mergeSubTab === 'grid' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Gabungkan Nilai Sumatif — {activeSubject.name}
              </h3>
              <p className="text-xs text-slate-500">
                Isi atau tambahkan komponen Nilai 1, Nilai 2, hingga Nilai SAS untuk semua siswa
                sekaligus. Rata-rata akhir siswa dihitung otomatis.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {maxSlots > 1 && (
                <button
                  type="button"
                  onClick={removeLastColumnFromAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Kolom N{maxSlots}
                </button>
              )}
              <button
                type="button"
                onClick={addColumnToAll}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Kolom Nilai {maxSlots + 1}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4 w-12 text-center">No</th>
                  <th className="py-2.5 px-4 min-w-[210px]">Nama Siswa</th>
                  <th className="py-2.5 px-4 w-24">Kelas</th>
                  <th className="py-2.5 px-4 w-24">NIS</th>
                  {Array.from({ length: maxSlots }).map((_, idx) => (
                    <th key={idx} className="py-2.5 px-2.5 text-right w-28">
                      Nilai {idx + 1}
                    </th>
                  ))}
                  <th className="py-2.5 px-4 text-right bg-slate-100/80 w-28">Rerata Mapel</th>
                  <th className="py-2.5 px-4 text-right bg-blue-50/70 text-blue-900 w-32">
                    Rerata Akhir Siswa
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classStudents.map((student, sIdx) => {
                  const arr = student.scores[activeSubject.id] ?? [];
                  const subjAvg = calculateSubjectAverage(arr);
                  const overall = calculateStudentOverallWithKkm(
                    student,
                    subjects,
                    school.kkmDefault
                  );

                  return (
                    <tr key={student.id} className="hover:bg-slate-50/60">
                      <td className="py-2 px-4 text-center font-mono-num text-xs text-slate-500">
                        {sIdx + 1}
                      </td>
                      <td className="py-2 px-4 font-medium text-slate-900">{student.name}</td>
                      <td className="py-2 px-4 text-xs text-slate-600">{student.kelas}</td>
                      <td className="py-2 px-4 font-mono-num text-xs text-slate-500">
                        {student.nis}
                      </td>
                      {Array.from({ length: maxSlots }).map((_, slotIdx) => {
                        const val = arr[slotIdx];
                        return (
                          <td key={slotIdx} className="py-1.5 px-2">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              max={100}
                              value={val === undefined || Number.isNaN(val) ? '' : val}
                              placeholder="-"
                              onChange={(e) => updateCell(student.id, slotIdx, e.target.value)}
                              className="w-full px-2 py-1.5 text-xs font-mono-num text-right border border-slate-200 rounded focus:outline-none focus:border-blue-700 bg-white"
                            />
                          </td>
                        );
                      })}
                      <td className="py-2 px-4 text-right font-mono-num font-semibold text-slate-900 bg-slate-50/60">
                        {formatScore(subjAvg)}
                      </td>
                      <td className="py-2 px-4 text-right font-mono-num font-semibold text-blue-900 bg-blue-50/30">
                        {formatScore(overall.average)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Tempel Nilai dari Excel / Google Sheets — {activeSubject.name}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Salin tabel nilai dari Excel dengan format kolom:{' '}
              <span className="font-mono-num bg-slate-100 px-1.5 py-0.5 rounded">
                NIS atau Nama Siswa [Tab] Nilai 1 [Tab] Nilai 2 ...
              </span>
            </p>
          </div>

          {pasteSuccessMsg && (
            <div className="flex items-center gap-2 p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{pasteSuccessMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <span className="text-xs font-medium text-slate-700">Metode Penggabungan:</span>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="radio"
                name="importMode"
                checked={importMode === 'append'}
                onChange={() => setImportMode('append')}
                className="accent-blue-800"
              />
              Tambahkan sebagai Nilai Sumatif Baru (Gabung dengan nilai yang sudah ada)
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="radio"
                name="importMode"
                checked={importMode === 'replace'}
                onChange={() => setImportMode('replace')}
                className="accent-blue-800"
              />
              Timpa seluruh nilai pada mapel ini
            </label>
          </div>

          <textarea
            rows={6}
            value={pasteText}
            onChange={(e) => {
              setPasteText(e.target.value);
              setPasteSuccessMsg(null);
            }}
            placeholder={`Contoh (bisa langsung copy-paste dari Excel):\n13154\t85\t90\n13142\t88\t92\n13148\t78\t82`}
            className="w-full px-3 py-2.5 text-xs font-mono-num border border-slate-200 rounded-md focus:outline-none focus:border-blue-700"
          />

          {parsedPastePreview.length > 0 && (
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                Pratinjau Pencocokan Data ({parsedPastePreview.filter((p) => p.matchedStudent).length}{' '}
                dari {parsedPastePreview.length} baris cocok)
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 text-xs">
                {parsedPastePreview.map((row, idx) => (
                  <div key={idx} className="px-3 py-2 flex items-center justify-between gap-4">
                    <div>
                      <span className="font-mono-num text-slate-500 mr-2">{row.identifier}</span>
                      {row.matchedStudent ? (
                        <span className="font-medium text-emerald-700">
                          Cocok: {row.matchedStudent.name}
                        </span>
                      ) : (
                        <span className="text-red-600">Siswa tidak ditemukan</span>
                      )}
                    </div>
                    <div className="font-mono-num text-slate-700">
                      Nilai masuk: {row.scores.length > 0 ? row.scores.join(', ') : '-'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={applyPastedScores}
              disabled={
                parsedPastePreview.filter((p) => p.matchedStudent && p.scores.length > 0).length ===
                0
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              Gabungkan Nilai ke Data Siswa
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
