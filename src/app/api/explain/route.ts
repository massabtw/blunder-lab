import { NextRequest, NextResponse } from 'next/server';
import { formatEvalScore } from '@/lib/chess/accuracy';
import type { CoachRequest, CoachResponse } from '@/lib/chess/types';
import { analyzeHeuristic } from '@/lib/coach/heuristic';

const GROQ_MODEL = 'llama-3.3-70b-versatile';
const GROQ_TIMEOUT_MS = 10_000;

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

  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    const response: CoachResponse = {
      explanation: analyzeHeuristic(rawBody),
      source: 'heuristic',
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
    `Lance jogado (${rawBody.classification}): ${rawBody.playedSan}`,
    `Melhor lance (Stockfish): ${rawBody.bestSan}`,
    `Linha principal (PV): ${pvText}`,
    `Avaliação: ${beforeScore} -> ${afterScore} (queda de ${rawBody.winDrop.toFixed(1)}% de chance de vitória)`,
    '',
    'Explique em português claro e objetivo, em no máximo 4 linhas curtas:',
    '1) O que o lance jogado cedeu ou permitiu.',
    '2) Qual é a ideia tática ou posicional do melhor lance.',
    'Não use saudações nem repita o FEN.',
  ].join('\n');

  try {
    const groqRes = await fetch(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          temperature: 0.25,
          max_tokens: 240,
          messages: [
            {
              role: 'system',
              content:
                'Você é um treinador de xadrez objetivo e direto. Responda sempre em português do Brasil em no máximo 4 linhas.',
            },
            {
              role: 'user',
              content: userPrompt,
            },
          ],
        }),
        signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
      }
    );

    if (!groqRes.ok) {
      throw new Error(`Groq HTTP ${groqRes.status}`);
    }

    const data = (await groqRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('Resposta vazia do Groq');
    }

    const response: CoachResponse = {
      explanation: content,
      source: 'groq',
      model: GROQ_MODEL,
    };
    return NextResponse.json(response, { status: 200 });
  } catch {
    const fallback: CoachResponse = {
      explanation: analyzeHeuristic(rawBody),
      source: 'heuristic',
    };
    return NextResponse.json(fallback, { status: 200 });
  }
}
