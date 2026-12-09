import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { syncNativeTheme } from '../lib/nativeBridge';

export type ThemeMode = 'dark' | 'light';

const STORAGE_KEY = 'nekohub-theme';
const LEGACY_STORAGE_KEY = 'gravityhub-theme';

function readInitialTheme(): ThemeMode {
  try {
    const saved =
      window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'dark';
}

function applyThemeDom(theme: ThemeMode) {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#111114' : '#f6f6f8');
  }
  syncNativeTheme(theme);
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);

  useEffect(() => {
    applyThemeDom(theme);
  }, [theme]);

  const applyWithTransition = useCallback((computeNext: (prev: ThemeMode) => ThemeMode) => {
    const root = document.documentElement;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };

    if (!reduced && typeof docWithVT.startViewTransition === 'function') {
      root.classList.add('gh-theme-switching');
      try {
        const vt = docWithVT.startViewTransition(() => {
          flushSync(() => {
            setThemeState((prev) => {
              const next = computeNext(prev);
              if (next !== prev) applyThemeDom(next);
              return next;
            });
          });
        });
        void vt.finished.finally(() => {
          root.classList.remove('gh-theme-switching');
        });
        return;
      } catch {
        root.classList.remove('gh-theme-switching');
      }
    }

    if (!reduced) {
      root.classList.add('gh-theme-fade');
      window.setTimeout(() => root.classList.remove('gh-theme-fade'), 220);
    }
    setThemeState((prev) => {
      const next = computeNext(prev);
      if (next !== prev) applyThemeDom(next);
      return next;
    });
  }, []);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      applyWithTransition(() => next);
    },
    [applyWithTransition]
  );

  const toggleTheme = useCallback(() => {
    applyWithTransition((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, [applyWithTransition]);

  return { theme, setTheme, toggleTheme };
}
