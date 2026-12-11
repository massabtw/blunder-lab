import { NextRequest, NextResponse } from 'next/server';
import type { FcoCitation, OpeningGuideResponse } from '@/lib/chess/types';
import { searchFco } from '@/lib/rag/fcoSearch';

const GROQ_MODEL = 'llama-3.3-70b-versatile';
const GROQ_TIMEOUT_MS = 14_000;

interface OpeningGuideBody {
  openingName?: string;
  eco?: string;
  moves?: string[];
  question?: string;
}

function buildLocalFallback(
  openingName: string,
  eco: string | undefined,
  question: string | undefined,
  fcoAvailable: boolean,
  citations: FcoCitation[]
): OpeningGuideResponse {
  if (!fcoAvailable || citations.length === 0) {
    return {
      openingName,
      eco,
      summary: fcoAvailable
        ? `Não foram encontrados trechos específicos no índice local do FCO para "${openingName}". Tente pesquisar usando o nome tradicional em inglês ou código ECO.`
        : 'Índice local do livro Fundamental Chess Openings não encontrado (data/fco-index.json). Execute "npm run ingest:fco" para habilitar o guia completo.',
      whitePlans: [
        'Desenvolver peças menores rapidamente em direção ao centro e proteger o rei com o roque.',
      ],
      blackPlans: [
        'Contestar o centro adversário com rupturas de peões adequadas e completar o desenvolvimento.',
      ],
      pawnStructure:
        'Observe a tensão central entre os peões e evite criar fraquezas permanentes sem compensação.',
      commonMistakes: [
        'Mover a mesma peça várias vezes na abertura ou atrasar o roque com o centro aberto.',
      ],
      answer: question
        ? 'Sem conexão com Groq ou índice do FCO disponível para responder à pergunta específica.'
        : undefined,
      citations,
      source: 'local',
      fcoAvailable,
    };
  }

  return {
    openingName,
    eco,
    summary: `Trechos recuperados diretamente do Fundamental Chess Openings para ${openingName} (seção ${citations[0].section}, p. ${citations[0].page}). Configure GROQ_API_KEY para sintetizar os planos em português.`,
    whitePlans: citations
      .slice(0, 2)
      .map((c) => `[FCO p. ${c.page}] ${(c.excerpt ?? '').slice(0, 220)}...`),
    blackPlans: citations
      .slice(2, 4)
      .map((c) => `[FCO p. ${c.page}] ${(c.excerpt ?? '').slice(0, 220)}...`),
    pawnStructure: `Consulte as citações das páginas ${citations
      .map((c) => c.page)
      .join(', ')} para os detalhes de estrutura.`,
    commonMistakes: [
      'Atrasar o desenvolvimento ou ignorar as rupturas temáticas desta linha.',
    ],
    answer: question
      ? `Trecho relacionado encontrado em ${citations[0].section} (p. ${citations[0].page}): ${(citations[0].excerpt ?? '').slice(0, 260)}...`
      : undefined,
    citations,
    source: 'local',
    fcoAvailable,
  };
}

export async function POST(req: NextRequest) {
  let body: OpeningGuideBody;
  try {
    body = (await req.json()) as OpeningGuideBody;
  } catch {
    return NextResponse.json(
      { error: 'Corpo JSON inválido.' },
      { status: 400 }
    );
  }

  const openingName = body.openingName?.trim();
  if (!openingName) {
    return NextResponse.json(
      { error: 'Informe openingName para gerar o guia da abertura.' },
      { status: 400 }
    );
  }

  const eco = body.eco?.trim();
  const moves = Array.isArray(body.moves) ? body.moves.slice(0, 16) : [];
  const question = body.question?.trim();

  const rag = searchFco({
    openingName,
    eco,
    moves,
    query: question || 'plans pawn structure main line ideas mistakes',
    topK: 5,
  });

  const citations: FcoCitation[] = rag.hits.map((h) => ({
    section: h.chunk.section,
    page: h.chunk.page,
    excerpt: h.chunk.text.slice(0, 280),
  }));

  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      buildLocalFallback(openingName, eco, question, rag.available, citations),
      { status: 200 }
    );
  }

  const contextBlock =
    rag.hits.length > 0
      ? rag.hits
          .map(
            (h, idx) =>
              `[Trecho ${idx + 1} | Seção: ${h.chunk.section} | Página: ${h.chunk.page}]\n${h.chunk.text}`
          )
          .join('\n\n')
      : 'Nenhum trecho do índice local disponível; responda com precisão teórica geral.';

  const userPrompt = [
    `Abertura: ${openingName}${eco ? ` (ECO: ${eco})` : ''}`,
    moves.length > 0 ? `Lances principais: ${moves.join(' ')}` : '',
    question ? `Pergunta específica do jogador: ${question}` : '',
    '',
    'Trechos do livro Fundamental Chess Openings (FCO):',
    contextBlock,
    '',
    'Retorne EXCLUSIVAMENTE um JSON válido em português do Brasil com as seguintes chaves:',
    '{',
    '  "summary": "Resumo objetivo da abertura em 2-3 frases citando a página do FCO quando aplicável (ex: FCO, p. X).",',
    '  "whitePlans": ["Plano 1 das Brancas", "Plano 2 das Brancas", "Plano 3 das Brancas"],',
    '  "blackPlans": ["Plano 1 das Pretas", "Plano 2 das Pretas", "Plano 3 das Pretas"],',
    '  "pawnStructure": "Descrição clara da estrutura de peões típica e casas-chave (2-3 frases).",',
    '  "commonMistakes": ["Erro típico 1 a evitar", "Erro típico 2 a evitar"],',
    question
      ? '  "answer": "Resposta direta e didática em português à pergunta específica do jogador, citando a seção e página do FCO."'
      : '  "answer": ""',
    '}',
  ]
    .filter(Boolean)
    .join('\n');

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
          max_tokens: 780,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'Você é um Grande Mestre e instrutor de xadrez especialista no livro Fundamental Chess Openings (FCO). Traduza e sintetize os conceitos do livro sempre em português brasileiro claro, mantendo notação algébrica padrão (e4, Nf3, Bb5, O-O) e citando as páginas fornecidas.',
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
    const rawContent = data.choices?.[0]?.message?.content?.trim();
    if (!rawContent) {
      throw new Error('Resposta vazia do Groq');
    }

    const parsed = JSON.parse(rawContent) as Partial<OpeningGuideResponse>;

    const response: OpeningGuideResponse = {
      openingName,
      eco,
      summary: parsed.summary || 'Resumo indisponível.',
      whitePlans: Array.isArray(parsed.whitePlans)
        ? parsed.whitePlans.slice(0, 4)
        : [],
      blackPlans: Array.isArray(parsed.blackPlans)
        ? parsed.blackPlans.slice(0, 4)
        : [],
      pawnStructure: parsed.pawnStructure || '',
      commonMistakes: Array.isArray(parsed.commonMistakes)
        ? parsed.commonMistakes.slice(0, 4)
        : [],
      answer: question ? parsed.answer || '' : undefined,
      citations,
      source: 'groq',
      fcoAvailable: rag.available,
    };

    return NextResponse.json(response, { status: 200 });
  } catch {
    return NextResponse.json(
      buildLocalFallback(openingName, eco, question, rag.available, citations),
      { status: 200 }
    );
  }
}
