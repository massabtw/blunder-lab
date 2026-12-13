'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Compass,
  Eye,
  GraduationCap,
  Lightbulb,
  Loader2,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { BoardArrow } from '@/components/board/ArrowOverlay';
import type { BoardThemeId } from '@/components/board/boardThemes';
import { CapturedMaterialBar } from '@/components/board/CapturedMaterialBar';
import {
  ChessBoard,
  type SquareHighlightKind,
} from '@/components/board/ChessBoard';
import { PlaybackDock } from '@/components/review/PlaybackDock';
import { playChessSound, soundKindForMove } from '@/lib/audio/chessSounds';
import { computeMaterialSummary } from '@/lib/chess/material';
import {
  matchCatalogOpening,
  OPENINGS_CATALOG,
  type OpeningCatalogItem,
  type OpeningFamily,
} from '@/lib/chess/openingsCatalog';
import type { ColorSide, OpeningGuideResponse } from '@/lib/chess/types';
import {
  buildOpeningLineSteps,
  evaluateDrillAttempt,
  isPlayerTurnAtPly,
  loadOpeningDrillStore,
  recordDrillStepOutcome,
  type OpeningDrillStore,
} from '@/lib/openings/drillEngine';

interface OpeningExplorerProps {
  boardTheme: BoardThemeId;
  soundEnabled: boolean;
  initialSelection?: {
    openingName?: string;
    eco?: string;
    key: number;
  } | null;
}

type FamilyFilter = 'all' | OpeningFamily;

const FAMILY_FILTERS: Array<{ id: FamilyFilter; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: '1.e4', label: '1.e4' },
  { id: '1.d4', label: '1.d4' },
  { id: 'flank', label: 'Flanco' },
];

interface DrillDeviationState {
  playedSan: string;
  from: string;
  to: string;
  expectedSan: string;
  expectedFrom: string;
  expectedTo: string;
  hintLevel: 0 | 1 | 2;
  fcoNote: string | null;
  fcoPage?: number;
  loadingFco: boolean;
}

export function OpeningExplorer({
  boardTheme,
  soundEnabled,
  initialSelection,
}: OpeningExplorerProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [familyFilter, setFamilyFilter] = useState<FamilyFilter>('all');

  const [selectedItem, setSelectedItem] = useState<OpeningCatalogItem>(
    OPENINGS_CATALOG[0]
  );
  const [customTarget, setCustomTarget] = useState<{
    name: string;
    eco?: string;
  } | null>(null);

  const [stageMode, setStageMode] = useState<'explore' | 'drill'>('explore');
  const [drillSide, setDrillSide] = useState<ColorSide>(
    OPENINGS_CATALOG[0].recommendedSide
  );
  const [drillStore, setDrillStore] = useState<OpeningDrillStore>({});
  const [drillStreak, setDrillStreak] = useState(0);
  const [drillStepMistake, setDrillStepMistake] = useState(false);
  const [drillDeviation, setDrillDeviation] =
    useState<DrillDeviationState | null>(null);
  const [drillCompleted, setDrillCompleted] = useState(false);

  const [currentPly, setCurrentPly] = useState(OPENINGS_CATALOG[0].moves.length);
  const [orientation, setOrientation] = useState<ColorSide>('w');
  const [freeExploreFen, setFreeExploreFen] = useState<string | null>(null);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);

  const [guideCache, setGuideCache] = useState<
    Record<string, OpeningGuideResponse>
  >({});
  const [isLoadingGuide, setIsLoadingGuide] = useState(false);
  const [guideError, setGuideError] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [customAnswer, setCustomAnswer] = useState<OpeningGuideResponse | null>(
    null
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      setDrillStore(loadOpeningDrillStore());
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  // Sync when user jumps from Review or Raio-X ("Estudar no FCO ->")
  useEffect(() => {
    if (!initialSelection) return;
    const matched = matchCatalogOpening(
      initialSelection.openingName,
      initialSelection.eco
    );
    const id = window.setTimeout(() => {
      setIsAutoPlaying(false);
      setFreeExploreFen(null);
      setCustomAnswer(null);
      setStageMode('explore');
      setDrillDeviation(null);
      setDrillStepMistake(false);
      setDrillCompleted(false);
      if (matched) {
        setSelectedItem(matched);
        setCustomTarget(null);
        setCurrentPly(matched.moves.length);
        setOrientation(matched.recommendedSide);
        setDrillSide(matched.recommendedSide);
      } else if (initialSelection.openingName) {
        setCustomTarget({
          name: initialSelection.openingName,
          eco: initialSelection.eco,
        });
        setCurrentPly(0);
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [initialSelection]);

  const activeName = customTarget?.name ?? selectedItem.nameEn;
  const activeDisplayName = customTarget?.name ?? selectedItem.namePt;
  const activeEco = customTarget ? customTarget.eco : selectedItem.eco;
  const activeMoves = useMemo(
    () => (customTarget ? [] : selectedItem.moves),
    [customTarget, selectedItem]
  );

  const guideKey = `${activeName}::${activeEco ?? ''}`;
  const activeGuide = guideCache[guideKey] ?? null;

  // Compute positions for the active opening line
  const lineSteps = useMemo(
    () => buildOpeningLineSteps(activeMoves),
    [activeMoves]
  );

  // Auto-fetch FCO guide when opening changes (if not cached)
  useEffect(() => {
    if (guideCache[guideKey]) return;
    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setIsLoadingGuide(true);
      setGuideError(null);
      try {
        const res = await fetch('/api/opening-guide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            openingName: activeName,
            eco: activeEco,
            moves: activeMoves,
          }),
          signal: controller.signal,
        });
        const data = (await res.json()) as OpeningGuideResponse & {
          error?: string;
        };
        if (!res.ok) {
          setGuideError(data.error ?? 'Falha ao carregar guia do FCO.');
          return;
        }
        setGuideCache((prev) => ({ ...prev, [guideKey]: data }));
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setGuideError('Erro de conexão ao consultar o guia do FCO.');
      } finally {
        setIsLoadingGuide(false);
      }
    }, 60);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [guideKey, activeName, activeEco, activeMoves, guideCache]);

  // Auto-replay timer (explore mode only)
  useEffect(() => {
    if (!isAutoPlaying || stageMode !== 'explore') return;
    if (currentPly >= lineSteps.length) {
      const stopId = window.setTimeout(() => setIsAutoPlaying(false), 0);
      return () => window.clearTimeout(stopId);
    }
    const timer = window.setInterval(() => {
      setCurrentPly((prev) => {
        const next = Math.min(lineSteps.length, prev + 1);
        const step = lineSteps[next - 1];
        if (step) {
          playChessSound(soundKindForMove(step), soundEnabled);
        }
        if (next >= lineSteps.length) {
          setIsAutoPlaying(false);
        }
        return next;
      });
    }, 700);
    return () => window.clearInterval(timer);
  }, [isAutoPlaying, stageMode, currentPly, lineSteps, soundEnabled]);

  // Auto-opponent move in Opening Drill mode (~350ms delay)
  useEffect(() => {
    if (stageMode !== 'drill' || lineSteps.length === 0) return;
    if (currentPly >= lineSteps.length) return;
    if (isPlayerTurnAtPly(currentPly, drillSide)) return;

    const timer = window.setTimeout(() => {
      const nextStep = lineSteps[currentPly];
      if (!nextStep) return;
      const nextPly = currentPly + 1;
      setCurrentPly(nextPly);
      playChessSound(soundKindForMove(nextStep), soundEnabled);
      if (nextPly >= lineSteps.length) {
        setDrillCompleted(true);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [stageMode, lineSteps, currentPly, drillSide, soundEnabled]);

  function startDrill(side: ColorSide = drillSide) {
    setIsAutoPlaying(false);
    setFreeExploreFen(null);
    setDrillSide(side);
    setOrientation(side);
    setStageMode('drill');
    setCurrentPly(0);
    setDrillDeviation(null);
    setDrillStepMistake(false);
    setDrillCompleted(false);
  }

  function switchToExplore() {
    setStageMode('explore');
    setDrillDeviation(null);
    setDrillStepMistake(false);
    setDrillCompleted(false);
    setFreeExploreFen(null);
  }

  const filteredCatalog = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return OPENINGS_CATALOG.filter((item) => {
      if (familyFilter !== 'all' && item.family !== familyFilter) return false;
      if (!q) return true;
      return (
        item.namePt.toLowerCase().includes(q) ||
        item.nameEn.toLowerCase().includes(q) ||
        item.eco.toLowerCase().includes(q) ||
        item.tagline.toLowerCase().includes(q)
      );
    });
  }, [searchTerm, familyFilter]);

  function selectCatalogItem(item: OpeningCatalogItem) {
    setIsAutoPlaying(false);
    setFreeExploreFen(null);
    setCustomTarget(null);
    setCustomAnswer(null);
    setSelectedItem(item);
    setDrillDeviation(null);
    setDrillStepMistake(false);
    setDrillCompleted(false);
    setDrillStreak(0);
    setDrillSide(item.recommendedSide);
    setOrientation(item.recommendedSide);
    if (stageMode === 'drill') {
      setCurrentPly(0);
    } else {
      setCurrentPly(item.moves.length);
    }
  }

  function selectPly(ply: number) {
    if (stageMode === 'drill') return;
    const clamped = Math.max(0, Math.min(lineSteps.length, ply));
    setIsAutoPlaying(false);
    setFreeExploreFen(null);
    setCurrentPly(clamped);
    if (clamped > 0) {
      const step = lineSteps[clamped - 1];
      if (step) playChessSound(soundKindForMove(step), soundEnabled);
    }
  }

  async function fetchDeviationFcoExplanation(
    playedSan: string,
    expectedSan: string,
    movesSoFar: string[]
  ) {
    try {
      const q = `Na ${activeName}, após ${movesSoFar.join(' ') || 'início'}, por que o livro recomenda ${expectedSan} em vez de ${playedSan}? Qual é o plano da posição?`;
      const res = await fetch('/api/opening-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          openingName: activeName,
          eco: activeEco,
          moves: movesSoFar.concat(expectedSan),
          question: q,
        }),
      });
      const data = (await res.json()) as OpeningGuideResponse;
      if (!res.ok) return;
      setDrillDeviation((prev) => {
        if (!prev || prev.playedSan !== playedSan || prev.expectedSan !== expectedSan) {
          return prev;
        }
        return {
          ...prev,
          fcoNote: data.answer || data.summary,
          fcoPage: data.citations[0]?.page,
          loadingFco: false,
        };
      });
    } catch {
      setDrillDeviation((prev) =>
        prev ? { ...prev, loadingFco: false } : null
      );
    }
  }

  function handleBoardMove(move: {
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
  }) {
    if (stageMode === 'drill') {
      if (
        drillCompleted ||
        lineSteps.length === 0 ||
        !isPlayerTurnAtPly(currentPly, drillSide)
      ) {
        return;
      }

      const startFen =
        currentPly > 0
          ? lineSteps[currentPly - 1]?.fen
          : 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
      if (!startFen) return;

      let playedSan = `${move.from}-${move.to}`;
      try {
        const chess = new Chess(startFen);
        const testRes = chess.move(move);
        if (!testRes) return;
        playedSan = testRes.san;
      } catch {
        return;
      }

      const evalRes = evaluateDrillAttempt(lineSteps, currentPly, move);
      if (evalRes.correct && evalRes.expectedMove) {
        const nextStore = recordDrillStepOutcome(drillStore, selectedItem.id, {
          firstTry: !drillStepMistake,
          completedLine: evalRes.completedLine,
        });
        setDrillStore(nextStore);
        setDrillDeviation(null);
        setDrillStepMistake(false);
        setDrillStreak((prev) => prev + 1);
        setCurrentPly(evalRes.nextPly);
        playChessSound(soundKindForMove(evalRes.expectedMove), soundEnabled);

        if (evalRes.completedLine) {
          setDrillCompleted(true);
          window.setTimeout(() => {
            playChessSound('puzzle-success', soundEnabled);
          }, 160);
        }
        return;
      }

      if (evalRes.expectedMove) {
        const nextStore = recordDrillStepOutcome(drillStore, selectedItem.id, {
          firstTry: false,
          completedLine: false,
        });
        setDrillStore(nextStore);
        setDrillStepMistake(true);
        setDrillStreak(0);
        playChessSound('puzzle-error', soundEnabled);

        const cachedSummary = activeGuide?.whitePlans[0] || activeGuide?.summary || null;
        setDrillDeviation({
          playedSan,
          from: move.from,
          to: move.to,
          expectedSan: evalRes.expectedMove.san,
          expectedFrom: evalRes.expectedMove.from,
          expectedTo: evalRes.expectedMove.to,
          hintLevel: 0,
          fcoNote: cachedSummary,
          fcoPage: activeGuide?.citations[0]?.page,
          loadingFco: true,
        });

        const movesSoFar = lineSteps.slice(0, currentPly).map((s) => s.san);
        void fetchDeviationFcoExplanation(
          playedSan,
          evalRes.expectedMove.san,
          movesSoFar
        );
      }
      return;
    }

    const baseFen =
      freeExploreFen ??
      (currentPly > 0
        ? lineSteps[currentPly - 1]?.fen
        : 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') ??
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    try {
      const chess = new Chess(baseFen);
      const res = chess.move(move);
      if (!res) return;

      const nextStep = lineSteps[currentPly];
      if (
        !freeExploreFen &&
        nextStep &&
        nextStep.from === res.from &&
        nextStep.to === res.to
      ) {
        selectPly(currentPly + 1);
        return;
      }

      setFreeExploreFen(chess.fen());
      playChessSound(
        soundKindForMove({
          san: res.san,
          captured: res.captured,
          isCheck: chess.inCheck(),
        }),
        soundEnabled
      );
    } catch {
      // Ignore illegal moves
    }
  }

  async function handleAskFco(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim() || isAsking) return;

    setIsAsking(true);
    setGuideError(null);
    try {
      const res = await fetch('/api/opening-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          openingName: activeName,
          eco: activeEco,
          moves: activeMoves,
          question: question.trim(),
        }),
      });
      const data = (await res.json()) as OpeningGuideResponse & {
        error?: string;
      };
      if (!res.ok) {
        setGuideError(data.error ?? 'Erro ao consultar o tutor FCO.');
        return;
      }
      setCustomAnswer(data);
    } catch {
      setGuideError('Falha ao enviar pergunta ao FCO.');
    } finally {
      setIsAsking(false);
    }
  }

  const currentStep = currentPly > 0 ? lineSteps[currentPly - 1] ?? null : null;
  const boardFen =
    freeExploreFen ??
    currentStep?.fen ??
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const drillArrows: BoardArrow[] = useMemo(() => {
    if (stageMode !== 'drill' || !drillDeviation) return [];
    const list: BoardArrow[] = [
      {
        from: drillDeviation.from,
        to: drillDeviation.to,
        kind: 'error',
      },
    ];
    if (drillDeviation.hintLevel >= 2) {
      list.push({
        from: drillDeviation.expectedFrom,
        to: drillDeviation.expectedTo,
        kind: 'best',
      });
    }
    return list;
  }, [stageMode, drillDeviation]);

  const drillHighlightedSquares: Record<string, SquareHighlightKind> =
    useMemo(() => {
      if (stageMode !== 'drill' || !drillDeviation) return {};
      const map: Record<string, SquareHighlightKind> = {
        [drillDeviation.to]: 'error',
      };
      if (drillDeviation.hintLevel >= 1) {
        map[drillDeviation.expectedFrom] = 'hint';
      }
      return map;
    }, [stageMode, drillDeviation]);

  const material = useMemo(
    () => computeMaterialSummary(boardFen),
    [boardFen]
  );

  const activeMastery = !customTarget ? drillStore[selectedItem.id] : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
      {/* Left: Catalog + FCO Free Search */}
      <aside className="flex w-full shrink-0 flex-col border-b border-zinc-800 bg-[#09090b] lg:h-full lg:w-[292px] lg:overflow-hidden lg:border-b-0 lg:border-r">
        <div className="space-y-2.5 border-b border-zinc-800 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              id="fco-opening-search"
              name="openingSearch"
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar abertura ou ECO..."
              aria-label="Buscar abertura ou código ECO"
              className="h-8 w-full rounded-md border border-zinc-800 bg-zinc-950 pl-8 pr-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
            />
          </div>

          <div
            className="grid grid-cols-4 rounded-md border border-zinc-800 bg-zinc-950 p-0.5"
            role="tablist"
            aria-label="Filtrar família de abertura"
          >
            {FAMILY_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={familyFilter === f.id}
                onClick={() => setFamilyFilter(f.id)}
                className={`rounded px-1.5 py-1 text-[11px] font-medium transition ${
                  familyFilter === f.id
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {searchTerm.trim().length >= 2 && (
            <button
              type="button"
              onClick={() => {
                setCustomTarget({ name: searchTerm.trim() });
                setCustomAnswer(null);
                setFreeExploreFen(null);
                setStageMode('explore');
                setDrillDeviation(null);
                setCurrentPly(0);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/20"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Pesquisar &ldquo;{searchTerm.trim()}&rdquo; no FCO</span>
            </button>
          )}
        </div>

        <div className="max-h-60 flex-1 space-y-1.5 overflow-y-auto p-2 lg:max-h-none">
          {filteredCatalog.map((item) => {
            const active = !customTarget && selectedItem.id === item.id;
            const mastery = drillStore[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectCatalogItem(item)}
                className={`relative w-full rounded-md border p-2.5 text-left transition ${
                  active
                    ? 'border-emerald-500/50 bg-zinc-900/90'
                    : 'border-zinc-800/80 bg-zinc-950/70 hover:border-zinc-700 hover:bg-zinc-900/50'
                }`}
              >
                {active && (
                  <span className="absolute inset-y-2 left-0 w-[2px] rounded-r bg-emerald-400" />
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-zinc-100">
                    {item.namePt}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {mastery && mastery.attempts > 0 && (
                      <span
                        title={`Maestria no Drill (${mastery.firstTryCorrect}/${mastery.attempts} de 1ª)`}
                        className={`rounded border px-1.5 py-0.2 font-mono text-[10px] tabular-nums ${
                          mastery.masteryPct >= 80
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                        }`}
                      >
                        {mastery.masteryPct}%
                      </span>
                    )}
                    <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.2 font-mono text-[10px] text-zinc-400">
                      {item.eco}
                    </span>
                  </div>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-zinc-500">
                  {item.tagline}
                </p>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Center: Interactive Opening Board */}
      <section className="flex min-w-0 flex-1 flex-col items-center justify-center bg-[#0b0b0f] px-4 py-4 lg:overflow-hidden lg:px-6 lg:py-4">
        <div className="flex w-full max-w-[600px] flex-col gap-2.5 lg:max-w-[min(620px,calc(100vh-205px))]">
          {/* Header + Explore / Drill Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Compass className="h-3.5 w-3.5 text-emerald-400" />
              <span className="font-semibold text-zinc-100">
                {activeDisplayName}
              </span>
              {activeEco && (
                <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                  {activeEco}
                </span>
              )}
              {activeMastery && activeMastery.attempts > 0 && (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] tabular-nums text-emerald-300">
                  Maestria {activeMastery.masteryPct}%
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {!customTarget && lineSteps.length > 0 && (
                <div
                  className="flex items-center rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]"
                  role="tablist"
                  aria-label="Modo de estudo da abertura"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={stageMode === 'explore'}
                    onClick={switchToExplore}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      stageMode === 'explore'
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Explorar
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={stageMode === 'drill'}
                    onClick={() => startDrill(drillSide)}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${
                      stageMode === 'drill'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <GraduationCap className="h-3 w-3" />
                    Treinar Linha (Drill)
                  </button>
                </div>
              )}

              {stageMode === 'explore' && (
                <CapturedMaterialBar
                  capturedPieces={
                    orientation === 'w'
                      ? material.capturedByBlack
                      : material.capturedByWhite
                  }
                  pieceColor={orientation === 'w' ? 'w' : 'b'}
                  advantage={
                    orientation === 'w'
                      ? material.blackAdvantage
                      : material.whiteAdvantage
                  }
                />
              )}
            </div>
          </div>

          <ChessBoard
            fen={boardFen}
            orientation={orientation}
            theme={boardTheme}
            interactive={
              stageMode === 'explore' ||
              (!drillCompleted &&
                lineSteps.length > 0 &&
                isPlayerTurnAtPly(currentPly, drillSide))
            }
            lastMove={
              !freeExploreFen && currentStep
                ? { from: currentStep.from, to: currentStep.to }
                : null
            }
            arrows={drillArrows}
            highlightedSquares={drillHighlightedSquares}
            onMove={handleBoardMove}
          />

          {stageMode === 'drill' ? (
            <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/90 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-zinc-400">
                    Jogar de:
                  </span>
                  <div className="flex items-center rounded border border-zinc-800 bg-[#09090b] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => startDrill('w')}
                      className={`rounded px-2 py-0.5 transition ${
                        drillSide === 'w'
                          ? 'bg-zinc-800 text-zinc-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Brancas
                    </button>
                    <button
                      type="button"
                      onClick={() => startDrill('b')}
                      className={`rounded px-2 py-0.5 transition ${
                        drillSide === 'b'
                          ? 'bg-zinc-800 text-zinc-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Pretas
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                  <span className="text-zinc-400">
                    Progresso:{' '}
                    <span className="text-zinc-100">
                      {currentPly}/{lineSteps.length}
                    </span>
                  </span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-emerald-400">
                    Sequência: {drillStreak}
                  </span>
                  <button
                    type="button"
                    onClick={() => startDrill(drillSide)}
                    className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reiniciar
                  </button>
                </div>
              </div>

              {drillCompleted ? (
                <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-emerald-200">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      Linha completa da {activeDisplayName}! Excelente retenção.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => startDrill(drillSide)}
                    className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/30"
                  >
                    Treinar novamente
                  </button>
                </div>
              ) : drillDeviation ? (
                <div className="space-y-2 rounded-md border border-red-500/35 bg-red-500/10 p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-red-200">
                      <XCircle className="h-4 w-4 shrink-0 text-red-400" />
                      <span>
                        <span className="font-mono font-semibold">
                          {drillDeviation.playedSan}
                        </span>{' '}
                        sai da linha principal. Tente o lance teórico no tabuleiro.
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDrillDeviation((prev) =>
                            prev && prev.hintLevel < 1
                              ? { ...prev, hintLevel: 1 }
                              : prev
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/25"
                      >
                        <Lightbulb className="h-3 w-3" />
                        Ver dica
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDrillDeviation((prev) =>
                            prev ? { ...prev, hintLevel: 2 } : prev
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/25"
                      >
                        <Eye className="h-3 w-3" />
                        Mostrar lance
                        {drillDeviation.hintLevel >= 2 &&
                          ` (${drillDeviation.expectedSan})`}
                      </button>
                    </div>
                  </div>

                  <div className="rounded border border-zinc-800/90 bg-zinc-950/90 px-2.5 py-2 text-[11px] leading-relaxed text-zinc-300">
                    <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                      <span className="inline-flex items-center gap-1">
                        <Sparkles className="h-3 w-3" />
                        Plano no FCO
                      </span>
                      {drillDeviation.fcoPage && (
                        <span className="font-mono text-zinc-400">
                          FCO · p. {drillDeviation.fcoPage}
                        </span>
                      )}
                    </div>
                    {drillDeviation.loadingFco && !drillDeviation.fcoNote ? (
                      <span className="inline-flex items-center gap-1.5 text-zinc-400">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Consultando explicação do FCO...
                      </span>
                    ) : (
                      <p>{drillDeviation.fcoNote}</p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-md border border-zinc-800 bg-[#09090b] px-3 py-2 text-zinc-300">
                  <span>
                    {isPlayerTurnAtPly(currentPly, drillSide)
                      ? `Sua vez (${drillSide === 'w' ? 'Brancas' : 'Pretas'}) — jogue o próximo lance da linha.`
                      : 'Adversário jogando a resposta teórica...'}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-500">
                    {lineSteps
                      .slice(0, currentPly)
                      .map((s) => s.san)
                      .join(' ') || 'Posição inicial'}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Line chips + Reset exploration */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {lineSteps.map((step) => {
                    const isCurrent = !freeExploreFen && step.ply === currentPly;
                    const movePrefix =
                      step.ply % 2 === 1 ? `${Math.ceil(step.ply / 2)}.` : '';
                    return (
                      <button
                        key={step.ply}
                        type="button"
                        onClick={() => selectPly(step.ply)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition ${
                          isCurrent
                            ? 'bg-emerald-500/20 font-semibold text-emerald-200 ring-1 ring-emerald-500/50'
                            : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        {movePrefix}
                        {step.san}
                      </button>
                    );
                  })}
                </div>

                {freeExploreFen && (
                  <button
                    type="button"
                    onClick={() => setFreeExploreFen(null)}
                    className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Voltar à linha
                  </button>
                )}
              </div>

              <PlaybackDock
                currentPly={currentPly}
                totalPlies={lineSteps.length}
                isExploring={Boolean(freeExploreFen)}
                isAutoPlaying={isAutoPlaying}
                onFirst={() => selectPly(0)}
                onPrev={() => selectPly(currentPly - 1)}
                onToggleAutoPlay={() => {
                  if (currentPly >= lineSteps.length) setCurrentPly(0);
                  setFreeExploreFen(null);
                  setIsAutoPlaying((prev) => !prev);
                }}
                onNext={() => selectPly(currentPly + 1)}
                onLast={() => selectPly(lineSteps.length)}
                onFlip={() =>
                  setOrientation((prev) => (prev === 'w' ? 'b' : 'w'))
                }
              />
            </>
          )}
        </div>
      </section>

      {/* Right: FCO Structured Guide & Tutor Q&A */}
      <aside className="flex w-full shrink-0 flex-col border-t border-zinc-800 bg-[#09090b] lg:h-full lg:w-[400px] lg:overflow-hidden lg:border-l lg:border-t-0 xl:w-[430px]">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-semibold tracking-tight text-zinc-100">
              Guia FCO em Português
            </span>
          </div>
          {activeGuide && (
            <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
              {activeGuide.source === 'groq' ? 'FCO + Groq' : 'Índice Local'}
            </span>
          )}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs leading-relaxed">
          {isLoadingGuide && !activeGuide ? (
            <div className="flex items-center gap-2 py-8 text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              <span>Consultando Fundamental Chess Openings...</span>
            </div>
          ) : guideError ? (
            <div className="rounded-md border border-red-900/50 bg-red-950/30 p-3 text-red-300">
              {guideError}
            </div>
          ) : activeGuide ? (
            <>
              <p className="text-zinc-200">{activeGuide.summary}</p>

              {/* Citations */}
              {activeGuide.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {activeGuide.citations.map((c, idx) => (
                    <span
                      key={`${c.section}-${c.page}-${idx}`}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300"
                    >
                      FCO · {c.section} · p. {c.page}
                    </span>
                  ))}
                </div>
              )}

              {/* White Plans */}
              <div className="rounded-md border border-zinc-800 bg-zinc-950/80 p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                  <span className="h-2 w-2 rounded-full border border-zinc-500 bg-zinc-100" />
                  Planos das Brancas
                </div>
                <ul className="space-y-1 text-zinc-300">
                  {activeGuide.whitePlans.map((p, idx) => (
                    <li key={idx} className="flex gap-1.5">
                      <span className="font-mono text-emerald-400">•</span>
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Black Plans */}
              <div className="rounded-md border border-zinc-800 bg-zinc-950/80 p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                  <span className="h-2 w-2 rounded-full border border-zinc-500 bg-zinc-900" />
                  Planos das Pretas
                </div>
                <ul className="space-y-1 text-zinc-300">
                  {activeGuide.blackPlans.map((p, idx) => (
                    <li key={idx} className="flex gap-1.5">
                      <span className="font-mono text-sky-400">•</span>
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Pawn Structure */}
              {activeGuide.pawnStructure && (
                <div className="rounded-md border border-zinc-800 bg-zinc-950/80 p-3">
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Estrutura de Peões
                  </div>
                  <p className="text-zinc-300">{activeGuide.pawnStructure}</p>
                </div>
              )}

              {/* Common Mistakes */}
              {activeGuide.commonMistakes.length > 0 && (
                <div className="rounded-md border border-amber-500/25 bg-amber-500/5 p-3">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Erros Típicos a Evitar
                  </div>
                  <ul className="space-y-1 text-zinc-300">
                    {activeGuide.commonMistakes.map((m, idx) => (
                      <li key={idx} className="flex gap-1.5">
                        <span className="font-mono text-amber-400">!</span>
                        <span>{m}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Specific Q&A Answer */}
              {customAnswer?.answer && (
                <div className="rounded-md border border-emerald-500/35 bg-emerald-500/10 p-3">
                  <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      Resposta do Tutor FCO
                    </span>
                    {customAnswer.citations[0] && (
                      <span className="font-mono">
                        p. {customAnswer.citations[0].page}
                      </span>
                    )}
                  </div>
                  <p className="text-zinc-100">{customAnswer.answer}</p>
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Ask FCO Box */}
        <form
          onSubmit={handleAskFco}
          className="border-t border-zinc-800 bg-[#0b0b0f] p-3"
        >
          <label
            htmlFor="ask-fco-input"
            className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-zinc-500"
          >
            Pergunte ao FCO sobre esta abertura
          </label>
          <div className="flex gap-1.5">
            <input
              id="ask-fco-input"
              name="fcoQuestion"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ex.: Por que c3 é melhor que Nc3 aqui?"
              className="h-8 min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isAsking || !question.trim()}
              aria-label="Enviar pergunta ao FCO"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isAsking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
