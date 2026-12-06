'use client';

import * as React from 'react';

export type ThemeMode = 'dark' | 'light';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue>({
  theme: 'dark',
  setTheme: () => {},
  toggleTheme: () => {},
});

function applyThemeToDocument(next: ThemeMode) {
  document.documentElement.setAttribute('data-theme', next);
  if (next === 'dark') {
    document.documentElement.classList.add('dark');
    document.documentElement.classList.remove('light');
  } else {
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = React.useState<ThemeMode>('dark');

  const setTheme = React.useCallback((next: ThemeMode) => {
    setThemeState(next);
    applyThemeToDocument(next);
    try {
      localStorage.setItem('kudi-web-theme', next);
    } catch {}
  }, []);

  const toggleTheme = React.useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      applyThemeToDocument(next);
      try {
        localStorage.setItem('kudi-web-theme', next);
      } catch {}
      return next;
    });
  }, []);

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem('kudi-web-theme');
      if (saved === 'light' || saved === 'dark') {
        setThemeState(saved);
        applyThemeToDocument(saved);
      }
    } catch {}

    const onHarnessSync = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail === 'dark' || detail === 'light') {
        setThemeState(detail);
        applyThemeToDocument(detail);
      }
    };
    window.addEventListener('kudi-theme-sync', onHarnessSync);
    return () => window.removeEventListener('kudi-theme-sync', onHarnessSync);
  }, []);

  const value = React.useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return React.useContext(ThemeContext);
}

