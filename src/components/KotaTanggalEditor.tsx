import { useEffect, useState } from 'react';
import { CalendarDays, Check, X } from 'lucide-react';
import { formatKotaTanggal, parseKotaTanggal } from '../utils/kotaTanggal';

interface KotaTanggalEditorProps {
  value: string;
  onSave: (nextKotaTanggal: string) => void;
  compact?: boolean;
}

export function KotaTanggalEditor({
  value,
  onSave,
  compact = false,
}: KotaTanggalEditorProps) {
  const [editing, setEditing] = useState(false);
  const [city, setCity] = useState('');
  const [isoDate, setIsoDate] = useState('');
  const [manualText, setManualText] = useState(value);

  useEffect(() => {
    if (!editing) {
      setManualText(value);
    }
  }, [value, editing]);

  function openEditor() {
    const parsed = parseKotaTanggal(value);
    setCity(parsed.city);
    setIsoDate(parsed.isoDate);
    setManualText(value || '');
    setEditing(true);
  }

  function handleCityChange(nextCity: string) {
    setCity(nextCity);
    if (isoDate) {
      setManualText(formatKotaTanggal(nextCity, isoDate));
    } else {
      setManualText(nextCity);
    }
  }

  function handleDateChange(nextIso: string) {
    setIsoDate(nextIso);
    if (nextIso) {
      setManualText(formatKotaTanggal(city, nextIso));
    }
  }

  function handleConfirm() {
    const finalText = manualText.trim().slice(0, 80);
    if (finalText) {
      onSave(finalText);
    }
    setEditing(false);
  }

  if (!editing) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
        <span>
          Kota/Tanggal: <strong className="text-slate-900">{value || '-'}</strong>
        </span>
        <button
          type="button"
          onClick={openEditor}
          className={`inline-flex items-center gap-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:border-blue-400 hover:text-blue-800 transition-colors whitespace-nowrap ${
            compact ? 'px-1.5 py-0.5 text-[11px] font-medium' : 'px-2 py-0.5 text-[11px] font-medium'
          }`}
        >
          <CalendarDays className="w-3 h-3" />
          Ubah Tanggal
        </button>
      </span>
    );
  }

  return (
    <div className="w-full sm:w-auto flex flex-wrap items-end gap-2 p-2.5 bg-blue-50/60 border border-blue-200 rounded-md text-xs">
      <label className="space-y-0.5">
        <span className="block text-[11px] font-medium text-slate-700">Kota</span>
        <input
          type="text"
          value={city}
          onChange={(e) => handleCityChange(e.target.value)}
          placeholder="Pasuruan"
          className="w-28 px-2 py-1 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-700"
        />
      </label>

      <label className="space-y-0.5">
        <span className="block text-[11px] font-medium text-slate-700">Pilih Tanggal</span>
        <input
          type="date"
          value={isoDate}
          onChange={(e) => handleDateChange(e.target.value)}
          className="px-2 py-1 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-700"
        />
      </label>

      <label className="space-y-0.5">
        <span className="block text-[11px] font-medium text-slate-700">Teks di Rapor</span>
        <input
          type="text"
          maxLength={80}
          value={manualText}
          onChange={(e) => setManualText(e.target.value)}
          placeholder="Pasuruan, 17 April 2025"
          className="w-44 px-2 py-1 text-xs font-medium bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-700"
        />
      </label>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleConfirm}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 whitespace-nowrap"
        >
          <Check className="w-3 h-3" />
          Simpan
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
        >
          <X className="w-3 h-3" />
          Batal
        </button>
      </div>
    </div>
  );
}
