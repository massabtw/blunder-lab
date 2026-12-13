'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ChevronDown,
  Download,
  PanelLeft,
  Play,
  Square,
  Swords,
  Volume2,
  VolumeX,
} from 'lucide-react';

import { BOARD_THEMES, type BoardThemeId } from '@/components/board/boardThemes';

export type BoardThemeKey = BoardThemeId;

const THEME_OPTIONS: Array<{
  id: BoardThemeId;
  label: string;
  light: string;
  dark: string;
}> = [
  { id: 'walnut', label: BOARD_THEMES.walnut.label, light: BOARD_THEMES.walnut.light, dark: BOARD_THEMES.walnut.dark },
  { id: 'slate', label: BOARD_THEMES.slate.label, light: BOARD_THEMES.slate.light, dark: BOARD_THEMES.slate.dark },
  { id: 'emerald', label: BOARD_THEMES.emerald.label, light: BOARD_THEMES.emerald.light, dark: BOARD_THEMES.emerald.dark },
];

const DEPTH_OPTIONS = [10, 12, 14] as const;

export type WorkspaceMode = 'review' | 'puzzles' | 'openings' | 'raiox';

interface TopHeaderProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  workspaceMode: WorkspaceMode;
  onWorkspaceModeChange: (mode: WorkspaceMode) => void;
  hasAnalysis: boolean;
  puzzleCount: number;
  globalPuzzleCount?: number;
  canExportPgn?: boolean;
  onExportPgn?: () => void;
  depth: number;
  onDepthChange: (depth: number) => void;
  boardTheme: BoardThemeKey;
  onBoardThemeChange: (theme: BoardThemeKey) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  isAnalyzing: boolean;
  progress: { current: number; total: number } | null;
  onAnalyze: () => void;
  onCancelAnalyze: () => void;
}

export function TopHeader({
  sidebarOpen,
  onToggleSidebar,
  workspaceMode,
  onWorkspaceModeChange,
  hasAnalysis,
  puzzleCount,
  globalPuzzleCount = 0,
  canExportPgn = false,
  onExportPgn,
  depth,
  onDepthChange,
  boardTheme,
  onBoardThemeChange,
  soundEnabled,
  onToggleSound,
  isAnalyzing,
  progress,
  onAnalyze,
  onCancelAnalyze,
}: TopHeaderProps) {
  const [themeOpen, setThemeOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!themeOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        themeMenuRef.current &&
        !themeMenuRef.current.contains(e.target as Node)
      ) {
        setThemeOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [themeOpen]);

  const pct =
    progress && progress.total > 0
      ? Math.round((progress.current / progress.total) * 100)
      : 0;

  const currentTheme =
    THEME_OPTIONS.find((t) => t.id === boardTheme) ?? THEME_OPTIONS[0];

  return (
    <header className="relative z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-zinc-800 bg-[#09090b]/95 px-3 backdrop-blur sm:px-4">
      {/* Left: Sidebar Toggle + Brand + Mode Switcher */}
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Recolher biblioteca' : 'Mostrar biblioteca'}
          aria-label={sidebarOpen ? 'Recolher biblioteca' : 'Mostrar biblioteca'}
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition ${
            sidebarOpen
              ? 'border-zinc-700 bg-zinc-900 text-zinc-100'
              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded border border-zinc-700/80 bg-zinc-900 font-mono text-[11px] font-bold tracking-tight text-emerald-400">
            BL
          </span>
          <span className="hidden text-sm font-semibold tracking-tight text-zinc-100 sm:inline">
            BlunderLab
          </span>
        </div>

        <div className="hidden h-4 w-px bg-zinc-800 md:block" />

        <nav
          className="flex items-center rounded-md border border-zinc-800 bg-zinc-950 p-0.5"
          aria-label="Modo de trabalho"
        >
          <button
            type="button"
            onClick={() => onWorkspaceModeChange('review')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition ${
              workspaceMode === 'review'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Revisão</span>
          </button>

          <button
            type="button"
            onClick={() => onWorkspaceModeChange('puzzles')}
            disabled={!hasAnalysis && globalPuzzleCount === 0}
            title={
              hasAnalysis || globalPuzzleCount > 0
                ? 'Treinar blunders e mistakes (partida atual ou banco global)'
                : 'Analise uma partida primeiro para gerar puzzles'
            }
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition ${
              workspaceMode === 'puzzles'
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                : hasAnalysis || globalPuzzleCount > 0
                  ? 'text-zinc-400 hover:text-zinc-200'
                  : 'cursor-not-allowed text-zinc-600'
            }`}
          >
            <Swords className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Treinar Meus Erros</span>
            <span className="sm:hidden">Puzzles</span>
            {(hasAnalysis || globalPuzzleCount > 0) && (
              <span className="rounded bg-zinc-800/90 px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-zinc-300">
                {hasAnalysis ? puzzleCount : globalPuzzleCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onWorkspaceModeChange('openings')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition ${
              workspaceMode === 'openings'
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Aberturas</span>
          </button>

          <button
            type="button"
            onClick={() => onWorkspaceModeChange('raiox')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition ${
              workspaceMode === 'raiox'
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Meu Raio-X</span>
            <span className="sm:hidden">Raio-X</span>
          </button>
        </nav>
      </div>

      {/* Right: Depth Segmented Control, Theme Popover, Sound, Analyze CTA */}
      <div className="flex items-center gap-2">
        {/* Custom Depth Segmented Control */}
        <div
          className="hidden items-center rounded-md border border-zinc-800 bg-zinc-950 p-0.5 sm:flex"
          role="group"
          aria-label="Profundidade do Stockfish"
        >
          {DEPTH_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              disabled={isAnalyzing}
              onClick={() => onDepthChange(opt)}
              className={`rounded px-2 py-1 font-mono text-[11px] font-medium tabular-nums transition ${
                depth === opt
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300'
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              D{opt}
            </button>
          ))}
        </div>

        {/* Custom Board Theme Popover */}
        <div ref={themeMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setThemeOpen((prev) => !prev)}
            aria-expanded={themeOpen}
            aria-label="Tema do tabuleiro"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            <span className="grid h-3.5 w-3.5 grid-cols-2 overflow-hidden rounded-[2px] border border-zinc-700">
              <span style={{ backgroundColor: currentTheme.light }} />
              <span style={{ backgroundColor: currentTheme.dark }} />
              <span style={{ backgroundColor: currentTheme.dark }} />
              <span style={{ backgroundColor: currentTheme.light }} />
            </span>
            <span className="hidden md:inline">{currentTheme.label}</span>
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
          </button>

          {themeOpen && (
            <div
              role="menu"
              aria-label="Escolher tema do tabuleiro"
              className="absolute right-0 top-10 z-50 w-44 rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 shadow-2xl"
            >
              <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Tema do Tabuleiro
              </div>
              {THEME_OPTIONS.map((t) => {
                const active = t.id === boardTheme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      onBoardThemeChange(t.id);
                      setThemeOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition ${
                      active
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="grid h-4 w-4 grid-cols-2 overflow-hidden rounded-[2px] border border-zinc-700">
                        <span style={{ backgroundColor: t.light }} />
                        <span style={{ backgroundColor: t.dark }} />
                        <span style={{ backgroundColor: t.dark }} />
                        <span style={{ backgroundColor: t.light }} />
                      </span>
                      {t.label}
                    </span>
                    {active && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Sound Toggle */}
        <button
          type="button"
          onClick={onToggleSound}
          title={soundEnabled ? 'Silenciar sons' : 'Ativar sons'}
          aria-label={soundEnabled ? 'Silenciar sons' : 'Ativar sons'}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition ${
            soundEnabled
              ? 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
              : 'border-zinc-800 bg-zinc-950 text-zinc-600 hover:border-zinc-700 hover:text-zinc-400'
          }`}
        >
          {soundEnabled ? (
            <Volume2 className="h-3.5 w-3.5" />
          ) : (
            <VolumeX className="h-3.5 w-3.5" />
          )}
        </button>

        {/* Export Annotated PGN */}
        {workspaceMode === 'review' && canExportPgn && onExportPgn && (
          <button
            type="button"
            onClick={onExportPgn}
            title="Exportar PGN anotado com avaliações e melhores lances"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            <Download className="h-3.5 w-3.5 text-zinc-400" />
            <span className="hidden xl:inline">Exportar PGN</span>
          </button>
        )}

        {/* Primary Analyze CTA */}
        {!isAnalyzing ? (
          <button
            type="button"
            onClick={onAnalyze}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-medium text-emerald-200 transition hover:border-emerald-400/60 hover:bg-emerald-500/25"
          >
            <Play className="h-3 w-3 fill-current text-emerald-400" />
            <span>{hasAnalysis ? 'Reanalisar' : 'Analisar'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onCancelAnalyze}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/15 px-3 font-mono text-xs font-medium tabular-nums text-red-200 transition hover:bg-red-500/25"
          >
            <Square className="h-3 w-3 fill-current text-red-400" />
            <span>Parar {pct}%</span>
          </button>
        )}
      </div>

      {/* Hairline progress bar */}
      {isAnalyzing && progress && (
        <div
          className="absolute inset-x-0 bottom-0 h-[2px] bg-zinc-900"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full bg-emerald-400 transition-all duration-150 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </header>
  );
}
