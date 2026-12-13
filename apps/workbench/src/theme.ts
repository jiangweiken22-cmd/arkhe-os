import { useCallback, useState } from 'react';

/** 主题：<html data-theme>。首次加载跟随 prefers-color-scheme，用户切换后写进 localStorage('arkhe.theme')。 */
export type Theme = 'light' | 'dark';

const KEY = 'arkhe.theme';

function readSaved(): Theme | null {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    return null; // 读不到（隐私模式等）就跟随系统
  }
}

/** 在 React 挂载前调用：定好主题和版本，避免首屏闪一下。 */
export function initTheme(): Theme {
  const theme: Theme = readSaved() ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
  // 少年版本期没有切换入口，固定成人版（design.md §7）。
  document.documentElement.dataset.edition = 'executive';
  return theme;
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const toggle = useCallback(() => {
    const next: Theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* 写不进去只影响下次加载的记忆 */
    }
    setTheme(next);
  }, []);
  return [theme, toggle];
}
