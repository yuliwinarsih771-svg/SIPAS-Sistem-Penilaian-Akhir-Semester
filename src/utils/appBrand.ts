import {
  DEFAULT_APP_NAME,
  DEFAULT_LOGO_COLOR,
  DEFAULT_LOGO_PRESET,
  getAppName,
  sanitizeAppLogoColor,
  sanitizeAppLogoPreset,
  sanitizeAppLogoUrl,
} from '../constants/defaultData';
import { AppLogoColor, AppLogoPreset } from '../types/sas';

const APP_NAME_CACHE_KEY = 'raporsas_custom_app_name';
const APP_BRAND_CACHE_KEY = 'raporsas_custom_app_brand';

export interface CachedAppBrand {
  appName: string;
  appLogoUrl: string;
  appLogoPreset: AppLogoPreset;
  appLogoColor: AppLogoColor;
}

export function getCachedAppBrand(): CachedAppBrand {
  const fallback: CachedAppBrand = {
    appName: DEFAULT_APP_NAME,
    appLogoUrl: '',
    appLogoPreset: DEFAULT_LOGO_PRESET,
    appLogoColor: DEFAULT_LOGO_COLOR,
  };
  try {
    if (typeof window === 'undefined') return fallback;
    const rawBrand = window.localStorage.getItem(APP_BRAND_CACHE_KEY);
    if (rawBrand) {
      const parsed = JSON.parse(rawBrand) as Partial<CachedAppBrand>;
      return {
        appName: getAppName(parsed.appName),
        appLogoUrl: sanitizeAppLogoUrl(parsed.appLogoUrl),
        appLogoPreset: sanitizeAppLogoPreset(parsed.appLogoPreset),
        appLogoColor: sanitizeAppLogoColor(parsed.appLogoColor),
      };
    }
    const rawName = window.localStorage.getItem(APP_NAME_CACHE_KEY);
    return {
      ...fallback,
      appName: getAppName(rawName ?? undefined),
    };
  } catch {
    return fallback;
  }
}

export function getCachedAppName(): string {
  return getCachedAppBrand().appName;
}

export function cacheAppBrand(brand: Partial<CachedAppBrand>): CachedAppBrand {
  const resolved: CachedAppBrand = {
    appName: getAppName(brand.appName),
    appLogoUrl: sanitizeAppLogoUrl(brand.appLogoUrl),
    appLogoPreset: sanitizeAppLogoPreset(brand.appLogoPreset),
    appLogoColor: sanitizeAppLogoColor(brand.appLogoColor),
  };
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(APP_NAME_CACHE_KEY, resolved.appName);
      window.localStorage.setItem(APP_BRAND_CACHE_KEY, JSON.stringify(resolved));
    }
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return resolved;
}

export function cacheAppName(appName?: string): string {
  const current = getCachedAppBrand();
  return cacheAppBrand({ ...current, appName }).appName;
}
