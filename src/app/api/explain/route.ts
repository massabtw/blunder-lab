import { NextRequest, NextResponse } from 'next/server';
import { formatEvalScore } from '@/lib/chess/accuracy';
import type { CoachRequest, CoachResponse, FcoCitation } from '@/lib/chess/types';
import { analyzeHeuristic } from '@/lib/coach/heuristic';
import { callGroqChatCompletion } from '@/lib/coach/groqClient';
import { searchFco } from '@/lib/rag/fcoSearch';

const GROQ_TIMEOUT_MS = 12_000;

function isValidCoachRequest(body: unknown): body is CoachRequest {
  if (!body || typeof body !== 'object') return false;
  const r = body as Partial<CoachRequest>;
  return (
    typeof r.fen === 'string' &&
    typeof r.playedSan === 'string' &&
    typeof r.bestSan === 'string' &&
    (r.playerColor === 'w' || r.playerColor === 'b')
  );
}

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Corpo JSON inválido.' },
      { status: 400 }
    );
  }

  if (!isValidCoachRequest(rawBody)) {
    return NextResponse.json(
      { error: 'Parâmetros insuficientes para explicar o lance.' },
      { status: 400 }
    );
  }

  // Enrich with FCO excerpts when in opening phase or when opening context is present
  let citations: FcoCitation[] = [];
  let fcoContextText = '';
  const shouldQueryFco =
    rawBody.phase === 'opening' ||
    Boolean(rawBody.openingName || rawBody.eco);

  if (shouldQueryFco) {
    const rag = searchFco({
      openingName: rawBody.openingName,
      eco: rawBody.eco,
      moves: [rawBody.playedSan, rawBody.bestSan, ...rawBody.pvSan.slice(0, 3)],
      query: `${rawBody.openingName ?? ''} ${rawBody.playedSan} ${rawBody.bestSan} plan`,
      topK: 2,
    });
    if (rag.available && rag.hits.length > 0) {
      citations = rag.hits.map((h) => ({
        section: h.chunk.section,
        page: h.chunk.page,
      }));
      fcoContextText = rag.hits
        .map(
          (h) =>
            `[FCO — ${h.chunk.section}, p. ${h.chunk.page}]: ${h.chunk.text.slice(0, 520)}`
        )
        .join('\n');
    }
  }

  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    const response: CoachResponse = {
      explanation: analyzeHeuristic(rawBody),
      source: 'heuristic',
      citations: citations.length > 0 ? citations : undefined,
    };
    return NextResponse.json(response, { status: 200 });
  }

  const sideLabel = rawBody.playerColor === 'w' ? 'Brancas' : 'Pretas';
  const beforeScore = formatEvalScore({
    cp: rawBody.evalBeforeCp,
    mate: rawBody.evalBeforeMate,
  });
  const afterScore = formatEvalScore({
    cp: rawBody.evalAfterCp,
    mate: rawBody.evalAfterMate,
  });
  const pvText =
    rawBody.pvSan.length > 0 ? rawBody.pvSan.join(' ') : rawBody.bestSan;

  const userPrompt = [
    `FEN antes do lance: ${rawBody.fen}`,
    `Lado do jogador: ${sideLabel}`,
    rawBody.phase ? `Fase: ${rawBody.phase}` : '',
    rawBody.openingName
      ? `Abertura: ${rawBody.openingName}${rawBody.eco ? ` (${rawBody.eco})` : ''}`
      : '',
    rawBody.themes && rawBody.themes.length > 0
      ? `Temas detectados: ${rawBody.themes.join(', ')}`
      : '',
    `Lance jogado (${rawBody.classification}): ${rawBody.playedSan}`,
    `Melhor lance (Stockfish): ${rawBody.bestSan}`,
    `Linha principal (PV): ${pvText}`,
    `Avaliação: ${beforeScore} -> ${afterScore} (queda de ${rawBody.winDrop.toFixed(1)}% de chance de vitória)`,
    fcoContextText
      ? `\nTrechos relevantes do livro Fundamental Chess Openings (FCO):\n${fcoContextText}`
      : '',
    '',
    'Explique em português claro e objetivo, em no máximo 4 linhas curtas:',
    '1) O que o lance jogado cedeu ou permitiu.',
    '2) Qual é a ideia tática ou posicional do melhor lance.',
    fcoContextText
      ? '3) Quando o erro tiver relação com os planos da abertura, conecte brevemente com o livro citando "(Fonte: FCO, p. X)".'
      : '',
    'Não use saudações nem repita o FEN.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const result = await callGroqChatCompletion({
      apiKey,
      systemPrompt:
        'Você é um treinador de xadrez objetivo e direto. Responda sempre em português do Brasil em no máximo 4 linhas.',
      userPrompt,
      maxTokens: 900,
      timeoutMs: GROQ_TIMEOUT_MS,
    });

    const response: CoachResponse = {
      explanation: result.content,
      source: 'groq',
      model: result.model,
      citations: citations.length > 0 ? citations : undefined,
    };
    return NextResponse.json(response, { status: 200 });
  } catch {
    const fallback: CoachResponse = {
      explanation: analyzeHeuristic(rawBody),
      source: 'heuristic',
      citations: citations.length > 0 ? citations : undefined,
    };
    return NextResponse.json(fallback, { status: 200 });
  }
}
