import { useEffect, useLayoutEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';
type ResolvedTheme = Exclude<ThemePreference, 'system'>;
export interface ThemeState { preference: ThemePreference; setPreference: (preference: ThemePreference) => void }

const storageKey = 'probe.theme';

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(storageKey);
    if (value === 'light' || value === 'dark') return value;
  } catch { /* 存储不可用时仍可在本次运行中切换主题。 */ }
  return 'system';
}

function applyTheme(preference: ThemePreference, systemDark: boolean): void {
  const resolved: ResolvedTheme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export function initializeTheme(): void {
  applyTheme(readPreference(), window.matchMedia('(prefers-color-scheme: dark)').matches);
}

export function useTheme(): ThemeState {
  const [preference, setPreference] = useState<ThemePreference>(readPreference);
  const [systemDark, setSystemDark] = useState<boolean>((): boolean => window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect((): (() => void) => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    function changed(event: MediaQueryListEvent): void { setSystemDark(event.matches); }
    function storageChanged(event: StorageEvent): void {
      if (event.storageArea === localStorage && (event.key === storageKey || event.key === null)) setPreference(readPreference());
    }
    query.addEventListener('change', changed);
    window.addEventListener('storage', storageChanged);
    return (): void => { query.removeEventListener('change', changed); window.removeEventListener('storage', storageChanged); };
  }, []);

  useLayoutEffect((): void => {
    applyTheme(preference, systemDark);
    try { localStorage.setItem(storageKey, preference); } catch { /* 保留当前主题，忽略存储失败。 */ }
  }, [preference, systemDark]);

  return { preference, setPreference };
}
