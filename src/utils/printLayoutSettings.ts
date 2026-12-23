import { PrintOptions } from '../types/sas';

export type SignatureMode = 'none' | 'qr' | 'parent_line' | 'both';
export type KsSignaturePosition = 'below_wali' | 'center' | 'below_parent';
export type ShowWaliNameMode = 'show' | 'hide';

export interface PrintLayoutSettings {
  marginLeftMm: number;
  marginRightMm: number;
  marginTopMm: number;
  marginBottomMm: number;
  firstPageNumber: number;
  ksSignaturePosition: KsSignaturePosition;
  showWaliName: ShowWaliNameMode;
}

const STORAGE_KEY = 'raporsas_print_layout_settings_v2';
const LEGACY_STORAGE_KEY = 'raporsas_print_layout_settings_v1';

export const DEFAULT_PRINT_LAYOUT_SETTINGS: PrintLayoutSettings = {
  marginLeftMm: 20,
  marginRightMm: 20,
  marginTopMm: 20,
  marginBottomMm: 10,
  firstPageNumber: 1,
  ksSignaturePosition: 'center',
  showWaliName: 'show',
};

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function loadPrintLayoutSettings(): PrintLayoutSettings {
  try {
    const rawV2 = window.localStorage.getItem(STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<PrintLayoutSettings>;
      return {
        marginLeftMm: clampNumber(parsed.marginLeftMm, 20, 5, 45),
        marginRightMm: clampNumber(parsed.marginRightMm, 20, 5, 45),
        marginTopMm: clampNumber(parsed.marginTopMm, 20, 5, 45),
        marginBottomMm: clampNumber(parsed.marginBottomMm, 10, 5, 45),
        firstPageNumber: clampNumber(parsed.firstPageNumber, 1, 1, 99),
        ksSignaturePosition:
          parsed.ksSignaturePosition === 'center' ||
          parsed.ksSignaturePosition === 'below_parent' ||
          parsed.ksSignaturePosition === 'below_wali'
            ? parsed.ksSignaturePosition
            : 'center',
        showWaliName: parsed.showWaliName === 'hide' ? 'hide' : 'show',
      };
    }

    const rawV1 = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawV1) {
      const parsed = JSON.parse(rawV1) as Partial<PrintLayoutSettings>;
      return {
        marginLeftMm: clampNumber(parsed.marginLeftMm, 20, 5, 45),
        marginRightMm: clampNumber(parsed.marginRightMm, 20, 5, 45),
        marginTopMm: clampNumber(parsed.marginTopMm, 20, 5, 45),
        marginBottomMm: clampNumber(parsed.marginBottomMm, 10, 5, 45),
        firstPageNumber: clampNumber(parsed.firstPageNumber, 1, 1, 99),
        ksSignaturePosition: 'center',
        showWaliName: parsed.showWaliName === 'hide' ? 'hide' : 'show',
      };
    }

    return DEFAULT_PRINT_LAYOUT_SETTINGS;
  } catch {
    return DEFAULT_PRINT_LAYOUT_SETTINGS;
  }
}

export function savePrintLayoutSettings(settings: PrintLayoutSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clampMarginMm(value: number, fallback: number): number {
  return clampNumber(value, fallback, 5, 45);
}

export function clampFirstPageNumber(value: number): number {
  return clampNumber(value, 1, 1, 99);
}

export function deriveSignatureMode(options: PrintOptions): SignatureMode {
  if (options.showQrSignatures && options.showParentSignLine) return 'both';
  if (options.showQrSignatures) return 'qr';
  if (options.showParentSignLine) return 'parent_line';
  return 'none';
}

export function applySignatureModeToPrintOptions(
  mode: SignatureMode,
  current: PrintOptions
): PrintOptions {
  if (mode === 'both') {
    return { ...current, showQrSignatures: true, showParentSignLine: true };
  }
  if (mode === 'qr') {
    return { ...current, showQrSignatures: true, showParentSignLine: false };
  }
  if (mode === 'parent_line') {
    return { ...current, showQrSignatures: false, showParentSignLine: true };
  }
  return { ...current, showQrSignatures: false, showParentSignLine: false };
}
