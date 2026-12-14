import type { AnalyzedMove, EngineEval, GameAnalysis, ParsedGame } from './types.ts';

function formatEvalTag(ev: EngineEval): string | null {
  if (ev.mate !== null && ev.mate !== undefined) {
    return `[%eval #${ev.mate}]`;
  }
  if (ev.cp !== null && ev.cp !== undefined) {
    const pawns = (ev.cp / 100).toFixed(2);
    return `[%eval ${ev.cp >= 0 ? `+${pawns}` : pawns}]`;
  }
  return null;
}

function classificationToNag(move: AnalyzedMove): string | null {
  if (move.classification === 'brilliant') return '$3';
  if (move.classification === 'great') return '$1';
  if (move.classification === 'blunder') return '$4';
  if (move.classification === 'mistake') return '$2';
  if (move.classification === 'inaccuracy') return '$6';
  return null;
}

function sanitizeCommentText(text: string): string {
  return text.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

function buildMoveComment(move: AnalyzedMove): string | null {
  const parts: string[] = [];
  const evalTag = formatEvalTag(move.evalAfter);
  if (evalTag) {
    parts.push(evalTag);
  }

  if (move.classification === 'brilliant') {
    const pvLine = move.evalBefore.pvSan.slice(0, 4).join(' ');
    parts.push(
      pvLine ? `Brilhante (!!): ${pvLine}` : 'Sacrifício brilhante (!!)'
    );
  } else if (move.classification === 'great') {
    parts.push('Lance único (!)');
  } else if (
    move.classification === 'inaccuracy' ||
    move.classification === 'mistake' ||
    move.classification === 'blunder'
  ) {
    if (move.evalBefore.bestMoveSan) {
      const pvLine = move.evalBefore.pvSan.slice(0, 4).join(' ');
      parts.push(
        pvLine
          ? `Melhor: ${move.evalBefore.bestMoveSan} (${pvLine})`
          : `Melhor: ${move.evalBefore.bestMoveSan}`
      );
    }
    if (move.themes.length > 0) {
      parts.push(`Tema: ${move.themes.join(', ')}`);
    }
  }

  if (parts.length === 0) return null;
  return `{ ${sanitizeCommentText(parts.join(' '))} }`;
}

function escapePgnHeaderValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function exportAnnotatedPgn(
  parsedGame: ParsedGame,
  analysis?: GameAnalysis | null
): string {
  const h = parsedGame.headers;
  const headerLines: string[] = [
    `[Event "BlunderLab Analysis"]`,
    `[Site "BlunderLab"]`,
    `[Date "${escapePgnHeaderValue(h.date ?? '????.??.??')}"]`,
    `[Round "?"]`,
    `[White "${escapePgnHeaderValue(h.white)}"]`,
    `[Black "${escapePgnHeaderValue(h.black)}"]`,
    `[Result "${escapePgnHeaderValue(h.result || '*')}"]`,
  ];

  if (h.whiteElo) headerLines.push(`[WhiteElo "${h.whiteElo}"]`);
  if (h.blackElo) headerLines.push(`[BlackElo "${h.blackElo}"]`);
  if (h.timeControl) {
    headerLines.push(`[TimeControl "${escapePgnHeaderValue(h.timeControl)}"]`);
  }
  if (h.eco) headerLines.push(`[ECO "${escapePgnHeaderValue(h.eco)}"]`);
  if (h.opening) {
    headerLines.push(`[Opening "${escapePgnHeaderValue(h.opening)}"]`);
  }
  if (analysis) {
    headerLines.push(`[Annotator "BlunderLab (Stockfish D${analysis.depth})"]`);
  }

  const analyzedByPly = new Map<number, AnalyzedMove>();
  if (analysis) {
    for (const am of analysis.moves) {
      analyzedByPly.set(am.ply, am);
    }
  }

  const tokens: string[] = [];
  for (let i = 0; i < parsedGame.moves.length; i += 1) {
    const move = parsedGame.moves[i];
    if (move.color === 'w') {
      tokens.push(`${move.moveNumber}.`);
    } else if (i === 0) {
      tokens.push(`${move.moveNumber}...`);
    }

    tokens.push(move.san);

    const am = analyzedByPly.get(move.ply);
    if (am) {
      const nag = classificationToNag(am);
      if (nag) tokens.push(nag);
      const comment = buildMoveComment(am);
      if (comment) tokens.push(comment);
    }
  }

  tokens.push(h.result || '*');

  // Wrap lines cleanly near 80 chars for maximum chess software compatibility
  const moveLines: string[] = [];
  let currentLine = '';
  for (const tok of tokens) {
    if (!currentLine) {
      currentLine = tok;
    } else if (currentLine.length + 1 + tok.length <= 80) {
      currentLine += ` ${tok}`;
    } else {
      moveLines.push(currentLine);
      currentLine = tok;
    }
  }
  if (currentLine) {
    moveLines.push(currentLine);
  }

  return `${headerLines.join('\n')}\n\n${moveLines.join('\n')}\n`;
}
