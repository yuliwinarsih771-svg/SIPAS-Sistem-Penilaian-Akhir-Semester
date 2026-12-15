import { DEFAULT_APP_NAME, getAppName } from '../constants/defaultData';

const APP_NAME_CACHE_KEY = 'raporsas_custom_app_name';

export function getCachedAppName(): string {
  try {
    if (typeof window === 'undefined') return DEFAULT_APP_NAME;
    const raw = window.localStorage.getItem(APP_NAME_CACHE_KEY);
    return getAppName(raw ?? undefined);
  } catch {
    return DEFAULT_APP_NAME;
  }
}

export function cacheAppName(appName?: string): string {
  const resolved = getAppName(appName);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(APP_NAME_CACHE_KEY, resolved);
    }
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return resolved;
}
