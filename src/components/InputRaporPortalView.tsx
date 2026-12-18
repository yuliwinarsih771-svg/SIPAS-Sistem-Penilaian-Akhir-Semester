import { useMemo, useState } from 'react';
import { FilePlus2, LogOut, Shield } from 'lucide-react';
import { getAppName } from '../constants/defaultData';
import { SchoolConfig, Student, Subject } from '../types/sas';
import { AppBrandLogo } from './AppBrandLogo';
import { FinalReportInputView } from './FinalReportInputView';

interface InputRaporPortalViewProps {
  username: string;
  email?: string;
  displayName: string;
  school: SchoolConfig;
  subjects: Subject[];
  students: Student[];
  onCreateStudentReport: (studentData: Omit<Student, 'id'>) => Promise<Student>;
  onSaveExistingStudent: (updated: Student) => Promise<void>;
  onSignOut: () => void;
}

export function InputRaporPortalView({
  username,
  email,
  displayName,
  school,
  subjects,
  students,
  onCreateStudentReport,
  onSaveExistingStudent,
  onSignOut,
}: InputRaporPortalViewProps) {
  const [selectedClass, setSelectedClass] = useState<string>('ALL');

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    if (school.kelas?.trim()) set.add(school.kelas.trim());
    for (const c of school.classes ?? []) {
      if (c.trim()) set.add(c.trim());
    }
    for (const st of students) {
      if (st.kelas?.trim()) set.add(st.kelas.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [school.kelas, school.classes, students]);

  const appName = getAppName(school.appName);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <AppBrandLogo
              appName={appName}
              logoUrl={school.appLogoUrl}
              logoPreset={school.appLogoPreset}
              logoColor={school.appLogoColor}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 truncate">
                  {appName}
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded">
                  <FilePlus2 className="w-3 h-3" />
                  Input Data Rapor Jadi
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate">
                {school.namaSekolah} · Semester {school.semester} · {school.tahunPelajaran}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-md min-w-0">
              <Shield className="w-3.5 h-3.5 text-blue-800 shrink-0" />
              <div className="min-w-0 text-left">
                <p className="text-xs font-semibold text-slate-900 truncate max-w-[180px]">
                  {displayName}
                </p>
                <p className="text-[11px] font-mono-num text-slate-500 truncate max-w-[180px]">
                  {email || `@${username}`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1400px] w-full mx-auto p-4 sm:p-6 space-y-4">
        <div className="bg-blue-50/60 border border-blue-200 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-blue-950">
          <div>
            <p className="font-semibold">
              Mode Akses Terbatas: Khusus Input Data Rapor Jadi
            </p>
            <p className="text-blue-800">
              Akun Anda hanya memiliki akses untuk mengisi atau memperbarui data rapor jadi siswa (Halaman 1–3 &amp; Impor Massal Excel). Pengaturan sekolah, cetak, dan penghapusan data dikelola oleh Admin.
            </p>
          </div>
          <span className="font-mono-num text-[11px] font-semibold text-blue-900 bg-white px-2.5 py-1 border border-blue-200 rounded shrink-0 self-start sm:self-center">
            {students.length} siswa tercatat
          </span>
        </div>

        <FinalReportInputView
          students={students}
          subjects={subjects}
          school={school}
          selectedClass={selectedClass}
          availableClasses={availableClasses}
          onSelectClass={setSelectedClass}
          onCreateStudentReport={onCreateStudentReport}
          onSaveExistingStudent={onSaveExistingStudent}
        />
      </main>
    </div>
  );
}
