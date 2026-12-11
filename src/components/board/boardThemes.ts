export type BoardThemeId = 'walnut' | 'slate' | 'emerald';

export interface BoardThemePalette {
  id: BoardThemeId;
  label: string;
  light: string;
  dark: string;
  lightCoord: string;
  darkCoord: string;
  lastMoveLight: string;
  lastMoveDark: string;
  selectedLight: string;
  selectedDark: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardThemePalette> = {
  walnut: {
    id: 'walnut',
    label: 'Walnut',
    light: '#d8c5a8',
    dark: '#835c42',
    lightCoord: '#6e4a33',
    darkCoord: '#e9dcc6',
    lastMoveLight: '#e3cf82',
    lastMoveDark: '#b38d43',
    selectedLight: '#9bc49e',
    selectedDark: '#51875d',
  },
  slate: {
    id: 'slate',
    label: 'Slate',
    light: '#cbd5e1',
    dark: '#475569',
    lightCoord: '#334155',
    darkCoord: '#e2e8f0',
    lastMoveLight: '#d8d294',
    lastMoveDark: '#7b7c4f',
    selectedLight: '#8ecdb2',
    selectedDark: '#33755d',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald',
    light: '#dde5df',
    dark: '#4b785f',
    lightCoord: '#345845',
    darkCoord: '#e8f1eb',
    lastMoveLight: '#e6de8e',
    lastMoveDark: '#8b9944',
    selectedLight: '#9cd8b8',
    selectedDark: '#2f825b',
  },
};

const THEME_STORAGE_KEY = 'blunderlab:board-theme:v1';

export function loadBoardTheme(): BoardThemeId {
  if (typeof window === 'undefined') return 'walnut';
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'walnut' || val === 'slate' || val === 'emerald') {
      return val;
    }
    return 'walnut';
  } catch {
    return 'walnut';
  }
}

export function saveBoardTheme(theme: BoardThemeId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}
