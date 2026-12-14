'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { BookOpen } from 'lucide-react';
import type { ColorSide, MoveClassification } from '@/lib/chess/types';
import { ArrowOverlay, type BoardArrow } from './ArrowOverlay';
import { BOARD_THEMES, type BoardThemeId } from './boardThemes';
import { PieceSvg, type PieceType } from './pieces';

export type SquareHighlightKind = 'selected' | 'error' | 'best' | 'hint';

const MOVE_BADGE_STYLES: Record<
  Exclude<MoveClassification, 'good'>,
  { symbol: string; bg: string; text: string }
> = {
  brilliant: { symbol: '!!', bg: '#22d3ee', text: '#083344' },
  great: { symbol: '!', bg: '#60a5fa', text: '#082f49' },
  book: { symbol: 'L', bg: '#78350f', text: '#fde68a' },
  best: { symbol: '★', bg: '#10b981', text: '#052e16' },
  inaccuracy: { symbol: '?!', bg: '#38bdf8', text: '#082f49' },
  mistake: { symbol: '?', bg: '#f59e0b', text: '#451a03' },
  blunder: { symbol: '??', bg: '#ef4444', text: '#fef2f2' },
};

export interface ChessBoardProps {
  fen: string;
  orientation?: ColorSide;
  theme?: BoardThemeId;
  interactive?: boolean;
  lastMove?: { from: string; to: string } | null;
  moveBadge?: {
    square: string;
    classification: MoveClassification;
    isForced?: boolean;
  } | null;
  arrows?: BoardArrow[];
  highlightedSquares?: Record<string, SquareHighlightKind>;
  onMove?: (move: {
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
  }) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;
const PROMOTION_PIECES: Array<'q' | 'r' | 'b' | 'n'> = ['q', 'r', 'b', 'n'];

interface DragState {
  from: string;
  color: ColorSide;
  type: PieceType;
  x: number;
  y: number;
  startX: number;
  startY: number;
  active: boolean;
}

interface PendingPromotion {
  from: string;
  to: string;
  color: ColorSide;
}

export function ChessBoard({
  fen,
  orientation = 'w',
  theme = 'walnut',
  interactive = true,
  lastMove = null,
  moveBadge = null,
  arrows = [],
  highlightedSquares = {},
  onMove,
}: ChessBoardProps) {
  const palette = BOARD_THEMES[theme] ?? BOARD_THEMES.walnut;
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectionState, setSelectionState] = useState<{
    fen: string;
    square: string | null;
  }>({ fen, square: null });
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [promotionState, setPromotionState] = useState<
    (PendingPromotion & { fen: string }) | null
  >(null);
  const suppressNextClickRef = useRef(false);

  const selectedSquare =
    selectionState.fen === fen ? selectionState.square : null;
  const pendingPromotion =
    promotionState && promotionState.fen === fen ? promotionState : null;

  const setSelectedSquare = (
    updater: string | null | ((prev: string | null) => string | null)
  ) => {
    setSelectionState((prev) => {
      const current = prev.fen === fen ? prev.square : null;
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { fen, square: next };
    });
  };

  const setPendingPromotion = (value: PendingPromotion | null) => {
    setPromotionState(value ? { ...value, fen } : null);
  };

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const turn = chess.turn() as ColorSide;

  const legalTargets = useMemo(() => {
    const map = new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    if (!interactive || !selectedSquare) return map;
    try {
      const moves = chess.moves({
        square: selectedSquare as Square,
        verbose: true,
      });
      for (const m of moves) {
        const existing = map.get(m.to);
        map.set(m.to, {
          isCapture: Boolean(m.captured) || Boolean(existing?.isCapture),
          isPromotion: Boolean(m.promotion) || Boolean(existing?.isPromotion),
        });
      }
    } catch {
      return map;
    }
    return map;
  }, [chess, interactive, selectedSquare]);

  const squares = useMemo(() => {
    const orderedRanks = orientation === 'w' ? [...RANKS].reverse() : [...RANKS];
    const orderedFiles = orientation === 'w' ? [...FILES] : [...FILES].reverse();
    const list: Array<{
      square: string;
      file: string;
      rank: string;
      isLight: boolean;
      rowIndex: number;
      colIndex: number;
    }> = [];

    orderedRanks.forEach((rank, rowIndex) => {
      orderedFiles.forEach((file, colIndex) => {
        const fileNum = FILES.indexOf(file);
        const rankNum = RANKS.indexOf(rank);
        const isLight = (fileNum + rankNum) % 2 === 1;
        list.push({
          square: `${file}${rank}`,
          file,
          rank,
          isLight,
          rowIndex,
          colIndex,
        });
      });
    });

    return list;
  }, [orientation]);

  const pieceAt = useMemo(() => {
    const board = chess.board();
    const map = new Map<string, { color: ColorSide; type: PieceType }>();
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const cell = board[r][c];
        if (cell) {
          map.set(cell.square, {
            color: cell.color as ColorSide,
            type: cell.type as PieceType,
          });
        }
      }
    }
    return map;
  }, [chess]);

  function getSquareFromPoint(clientX: number, clientY: number): string | null {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const col = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;

    const file = orientation === 'w' ? FILES[col] : FILES[7 - col];
    const rank = orientation === 'w' ? RANKS[7 - row] : RANKS[row];
    return `${file}${rank}`;
  }

  function attemptMove(from: string, to: string): void {
    if (!interactive || !onMove || from === to) return;
    const legal = chess.moves({ square: from as Square, verbose: true });
    const matches = legal.filter((m) => m.to === to);
    if (matches.length === 0) return;

    const hasPromotion = matches.some((m) => Boolean(m.promotion));
    if (hasPromotion) {
      const piece = pieceAt.get(from);
      setPendingPromotion({
        from,
        to,
        color: piece?.color ?? turn,
      });
      setSelectedSquare(null);
      return;
    }

    setSelectedSquare(null);
    onMove({ from, to });
  }

  function handleSquareClick(square: string): void {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (!interactive || pendingPromotion) return;

    if (selectedSquare && legalTargets.has(square)) {
      attemptMove(selectedSquare, square);
      return;
    }

    const piece = pieceAt.get(square);
    if (piece && piece.color === turn) {
      setSelectedSquare((prev) => (prev === square ? null : square));
    } else {
      setSelectedSquare(null);
    }
  }

  function handlePointerDown(
    e: React.PointerEvent<HTMLButtonElement>,
    square: string
  ): void {
    if (!interactive || pendingPromotion || e.button !== 0) return;
    const piece = pieceAt.get(square);
    if (!piece || piece.color !== turn) return;

    const el = boardRef.current;
    if (!el) return;

    e.currentTarget.setPointerCapture(e.pointerId);

    setDragState({
      from: square,
      color: piece.color,
      type: piece.type,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
    });
  }

  function handlePointerMove(e: React.PointerEvent<HTMLButtonElement>): void {
    if (!dragState) return;
    const dist = Math.hypot(
      e.clientX - dragState.startX,
      e.clientY - dragState.startY
    );
    const becomingActive = !dragState.active && dist > 6;
    const active = dragState.active || becomingActive;
    if (becomingActive) {
      setSelectedSquare(dragState.from);
    }
    setDragState((prev) =>
      prev
        ? {
            ...prev,
            x: e.clientX,
            y: e.clientY,
            active,
          }
        : null
    );
  }

  function handlePointerUp(e: React.PointerEvent<HTMLButtonElement>): void {
    if (!dragState) return;
    const current = dragState;
    setDragState(null);

    if (current.active) {
      suppressNextClickRef.current = true;
      const dropSquare = getSquareFromPoint(e.clientX, e.clientY);
      if (dropSquare && dropSquare !== current.from) {
        attemptMove(current.from, dropSquare);
      } else {
        setSelectedSquare(current.from);
      }
    }
  }

  return (
    <div className="relative aspect-square w-full select-none overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 shadow-[0_20px_50px_rgba(0,0,0,0.65)]">
      <div
        ref={boardRef}
        className="relative grid h-full w-full grid-cols-8 grid-rows-8"
        role="grid"
        aria-label="Tabuleiro de xadrez"
      >
        {squares.map(({ square, file, rank, isLight, rowIndex, colIndex }) => {
          const piece = pieceAt.get(square);
          const isSelected = selectedSquare === square;
          const isLastMove =
            lastMove?.from === square || lastMove?.to === square;
          const highlightKind = highlightedSquares[square];
          const legal = legalTargets.get(square);
          const isDraggedOrigin = dragState?.active && dragState.from === square;

          let bgColor = isLight ? palette.light : palette.dark;
          if (isLastMove) {
            bgColor = isLight ? palette.lastMoveLight : palette.lastMoveDark;
          }
          if (isSelected) {
            bgColor = isLight ? palette.selectedLight : palette.selectedDark;
          }
          if (highlightKind === 'error') {
            bgColor = isLight ? '#e59999' : '#963838';
          } else if (highlightKind === 'best') {
            bgColor = isLight ? '#8dd4b5' : '#1e7855';
          } else if (highlightKind === 'hint') {
            bgColor = isLight ? '#ebd088' : '#9b7325';
          }

          const coordColor = isLight ? palette.lightCoord : palette.darkCoord;
          const badgeData =
            moveBadge &&
            moveBadge.square === square &&
            moveBadge.classification !== 'good' &&
            !(moveBadge.classification === 'best' && moveBadge.isForced)
              ? MOVE_BADGE_STYLES[moveBadge.classification]
              : null;

          return (
            <button
              key={square}
              type="button"
              data-square={square}
              onClick={() => handleSquareClick(square)}
              onPointerDown={(e) => handlePointerDown(e, square)}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              style={{ backgroundColor: bgColor }}
              className={`relative flex items-center justify-center p-[6%] transition-colors duration-100 focus:outline-none ${
                interactive && piece?.color === turn
                  ? 'cursor-grab active:cursor-grabbing'
                  : legal
                    ? 'cursor-pointer'
                    : 'cursor-default'
              }`}
              aria-label={`Casa ${square}`}
            >
              {/* Rank label on left edge */}
              {colIndex === 0 && (
                <span
                  style={{ color: coordColor }}
                  className="pointer-events-none absolute left-1 top-0.5 font-mono text-[10px] font-semibold leading-none opacity-80"
                >
                  {rank}
                </span>
              )}

              {/* File label on bottom edge */}
              {rowIndex === 7 && (
                <span
                  style={{ color: coordColor }}
                  className="pointer-events-none absolute bottom-0.5 right-1 font-mono text-[10px] font-semibold leading-none opacity-80"
                >
                  {file}
                </span>
              )}

              {/* Legal move indicator */}
              {legal && !legal.isCapture && (
                <span className="pointer-events-none z-10 h-[26%] w-[26%] rounded-full bg-zinc-950/30" />
              )}
              {legal && legal.isCapture && (
                <span className="pointer-events-none absolute inset-[7%] z-10 rounded-full border-[4px] border-zinc-950/35" />
              )}

              {/* Piece */}
              {piece && !isDraggedOrigin && (
                <div className="pointer-events-none relative z-10 h-full w-full drop-shadow-[0_2px_3px_rgba(0,0,0,0.45)]">
                  <PieceSvg color={piece.color} type={piece.type} />
                </div>
              )}

              {/* Move classification badge in top-right corner */}
              {badgeData && (
                <span
                  style={{
                    backgroundColor: badgeData.bg,
                    color: badgeData.text,
                    boxShadow:
                      moveBadge?.classification === 'brilliant'
                        ? '0 0 12px 2px rgba(34, 211, 238, 0.55)'
                        : undefined,
                  }}
                  className="pointer-events-none absolute right-[4%] top-[4%] z-30 flex h-[28%] w-[28%] min-h-[16px] min-w-[16px] items-center justify-center rounded-full border border-[#09090b] font-mono text-[10px] font-extrabold leading-none shadow-md"
                >
                  {moveBadge?.classification === 'book' ? (
                    <BookOpen className="h-[58%] w-[58%]" />
                  ) : (
                    badgeData.symbol
                  )}
                </span>
              )}
            </button>
          );
        })}

        {/* SVG Arrows Layer */}
        <ArrowOverlay arrows={arrows} orientation={orientation} />

        {/* Promotion chooser overlay */}
        {pendingPromotion && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-zinc-950/75 backdrop-blur-[2px]">
            <div className="flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 p-2 shadow-xl">
              <span className="px-2 text-xs font-medium text-zinc-400">
                Promover:
              </span>
              {PROMOTION_PIECES.map((promo) => (
                <button
                  key={promo}
                  type="button"
                  onClick={() => {
                    const move = {
                      from: pendingPromotion.from,
                      to: pendingPromotion.to,
                      promotion: promo,
                    };
                    setPendingPromotion(null);
                    onMove?.(move);
                  }}
                  className="h-12 w-12 rounded border border-zinc-700 bg-zinc-800 p-1.5 transition hover:border-emerald-500 hover:bg-zinc-700"
                  aria-label={`Promover para ${promo}`}
                >
                  <PieceSvg color={pendingPromotion.color} type={promo} />
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPendingPromotion(null)}
                className="ml-1 rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Floating dragged piece */}
      {dragState?.active && (
        <div
          className="pointer-events-none fixed z-50 h-14 w-14 -translate-x-1/2 -translate-y-1/2 drop-shadow-2xl"
          style={{ left: dragState.x, top: dragState.y }}
        >
          <PieceSvg color={dragState.color} type={dragState.type} />
        </div>
      )}
    </div>
  );
}
