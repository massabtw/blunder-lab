'use client';

import React from 'react';
import { PieceSvg, type PieceType } from '@/components/board/pieces';
import type { ColorSide } from '@/lib/chess/types';

interface CapturedMaterialBarProps {
  capturedPieces: Array<Exclude<PieceType, 'k'>>;
  pieceColor: ColorSide;
  advantage: number;
}

export function CapturedMaterialBar({
  capturedPieces,
  pieceColor,
  advantage,
}: CapturedMaterialBarProps) {
  if (capturedPieces.length === 0 && advantage === 0) return null;

  return (
    <div className="flex items-center gap-1">
      <div className="flex items-center -space-x-1">
        {capturedPieces.map((type, idx) => (
          <div key={`${type}-${idx}`} className="h-3.5 w-3.5 opacity-90">
            <PieceSvg color={pieceColor} type={type} />
          </div>
        ))}
      </div>
      {advantage > 0 && (
        <span className="ml-0.5 font-mono text-[10px] font-semibold tabular-nums text-zinc-400">
          +{advantage}
        </span>
      )}
    </div>
  );
}
