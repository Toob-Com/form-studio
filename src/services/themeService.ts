export type ThemePreference = 'system' | 'dark' | 'light';

const STORAGE_KEY = 'color-scheme';

export function getStoredThemePreference(): ThemePreference {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'dark' || val === 'light') return val;
  } catch {
    // ignore storage access errors
  }
  return 'system';
}

export function getSystemColorScheme(): 'dark' | 'light' {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'dark';
}

export function getResolvedColorScheme(pref: ThemePreference): 'dark' | 'light' {
  return pref === 'system' ? getSystemColorScheme() : pref;
}

export function applyThemePreference(pref: ThemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = pref === 'system' ? 'light dark' : pref;
  }
  try {
    if (pref === 'system') {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, pref);
    }
  } catch {
    // ignore storage errors while still applying meta tag
  }
}

/**
 * Two-state comfort toggle per modern-web-guidance:
 * Switches to the opposite of the currently rendered scheme; removes stored override
 * when the target matches the current system preference.
 */
export function toggleTwoStateTheme(): ThemePreference {
  const currentPref = getStoredThemePreference();
  const rendered = getResolvedColorScheme(currentPref);
  const target: 'dark' | 'light' = rendered === 'dark' ? 'light' : 'dark';
  const system = getSystemColorScheme();
  const nextPref: ThemePreference = target === system ? 'system' : target;
  applyThemePreference(nextPref);
  return nextPref;
}
