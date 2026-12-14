import { NextRequest, NextResponse } from 'next/server';
import { formatEvalScore } from '@/lib/chess/accuracy';
import type { CoachRequest, CoachResponse, FcoCitation } from '@/lib/chess/types';
import { buildVerifiedBoardFacts } from '@/lib/coach/boardFacts';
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

  // Only enrich with FCO excerpts during the opening phase (never middlegame/endgame)
  let citations: FcoCitation[] = [];
  let fcoContextText = '';
  const shouldQueryFco =
    rawBody.phase === 'opening' ||
    (rawBody.phase === undefined &&
      typeof rawBody.moveNumber === 'number' &&
      rawBody.moveNumber <= 12);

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

  const boardFacts = buildVerifiedBoardFacts(rawBody);

  const userPrompt = [
    `Lado do jogador: ${sideLabel}`,
    rawBody.phase ? `Fase: ${rawBody.phase}` : '',
    shouldQueryFco && rawBody.openingName
      ? `Abertura: ${rawBody.openingName}${rawBody.eco ? ` (${rawBody.eco})` : ''}`
      : '',
    rawBody.themes && rawBody.themes.length > 0
      ? `Temas detectados: ${rawBody.themes.join(', ')}`
      : '',
    `Avaliação: ${beforeScore} -> ${afterScore} (queda de ${rawBody.winDrop.toFixed(1)}% de chance de vitória)`,
    '',
    boardFacts.promptText,
    fcoContextText
      ? `\nTrechos relevantes do livro Fundamental Chess Openings (FCO):\n${fcoContextText}`
      : '',
    '',
    rawBody.classification === 'brilliant'
      ? 'Este é um LANCE BRILHANTE (!!). Explique em 2 a 3 frases curtas e diretas em português do Brasil (sem listas numeradas) por que o sacrifício funciona taticamente e qual a compensação/ataque gerado na continuação.'
      : 'Explique em 2 a 3 frases curtas e diretas em português do Brasil (sem listas numeradas), focando no que a punição real do adversário faz e por que o melhor lance evita isso.',
    fcoContextText
      ? 'Como este lance ocorreu na abertura, conecte brevemente com os trechos do FCO citando "(Fonte: FCO, p. X)" apenas se houver relação direta.'
      : 'NÃO cite livros nem aberturas (não é fase de abertura).',
  ]
    .filter((line) => line !== '')
    .join('\n');

  try {
    const result = await callGroqChatCompletion({
      apiKey,
      systemPrompt: [
        'Você é um treinador de xadrez objetivo e rigoroso com fatos.',
        'Use EXCLUSIVAMENTE os FATOS VERIFICADOS DO TABULEIRO fornecidos no prompt.',
        'É PROIBIDO inventar ou supor peças, casas, capturas, cravadas ou ameaças que não estejam descritas explicitamente nos fatos verificados.',
        'Responda em português brasileiro claro, em 2 a 3 frases curtas e naturais, sem lista numerada robótica e sem saudações.',
      ].join(' '),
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
