import { useEffect, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';

interface KepalaSekolahEditorProps {
  nama: string;
  nip: string;
  onSave: (next: { nama: string; nip: string }) => void;
  compact?: boolean;
}

export function KepalaSekolahEditor({
  nama,
  nip,
  onSave,
  compact = false,
}: KepalaSekolahEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draftNama, setDraftNama] = useState(nama);
  const [draftNip, setDraftNip] = useState(nip);

  useEffect(() => {
    if (!editing) {
      setDraftNama(nama);
      setDraftNip(nip);
    }
  }, [nama, nip, editing]);

  function openEditor() {
    setDraftNama(nama || '');
    setDraftNip(nip || '');
    setEditing(true);
  }

  function handleConfirm() {
    const cleanNama = draftNama.trim().slice(0, 100);
    const cleanNip = draftNip.trim().slice(0, 40);
    if (cleanNama) {
      onSave({ nama: cleanNama, nip: cleanNip });
    }
    setEditing(false);
  }

  if (!editing) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
        <span>
          Kepala Sekolah: <strong className="text-slate-900">{nama || '-'}</strong>
          {nip ? (
            <>
              {' '}
              (NIP <span className="font-mono-num">{nip}</span>)
            </>
          ) : null}
        </span>
        <button
          type="button"
          onClick={openEditor}
          className={`inline-flex items-center gap-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:border-blue-400 hover:text-blue-800 transition-colors whitespace-nowrap cursor-pointer ${
            compact ? 'px-1.5 py-0.5 text-[11px] font-medium' : 'px-2 py-0.5 text-[11px] font-medium'
          }`}
        >
          <Pencil className="w-3 h-3" />
          Ubah
        </button>
      </span>
    );
  }

  return (
    <div className="w-full sm:w-auto flex flex-wrap items-end gap-2 p-2.5 bg-blue-50/60 border border-blue-200 rounded-md text-xs">
      <label className="space-y-0.5">
        <span className="block text-[11px] font-medium text-slate-700">Nama Kepala Sekolah</span>
        <input
          type="text"
          maxLength={100}
          value={draftNama}
          onChange={(e) => setDraftNama(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleConfirm();
            } else if (e.key === 'Escape') {
              setEditing(false);
            }
          }}
          placeholder="Nama lengkap & gelar"
          className="w-56 px-2 py-1 text-xs font-medium bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-700"
        />
      </label>

      <label className="space-y-0.5">
        <span className="block text-[11px] font-medium text-slate-700">NIP</span>
        <input
          type="text"
          maxLength={40}
          value={draftNip}
          onChange={(e) => setDraftNip(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleConfirm();
            } else if (e.key === 'Escape') {
              setEditing(false);
            }
          }}
          placeholder="196606101990031017"
          className="w-40 px-2 py-1 text-xs font-mono-num bg-white border border-slate-300 rounded focus:outline-none focus:border-blue-700"
        />
      </label>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleConfirm}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 whitespace-nowrap cursor-pointer"
        >
          <Check className="w-3 h-3" />
          Simpan
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap cursor-pointer"
        >
          <X className="w-3 h-3" />
          Batal
        </button>
      </div>
    </div>
  );
}
