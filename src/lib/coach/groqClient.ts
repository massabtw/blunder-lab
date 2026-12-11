const CANDIDATE_GROQ_MODELS = [
  'openai/gpt-oss-120b',
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
] as const;

let cachedWorkingModel: string | null = null;

export interface GroqCompletionOptions {
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface GroqCompletionResult {
  content: string;
  model: string;
}

function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export async function callGroqChatCompletion(
  opts: GroqCompletionOptions
): Promise<GroqCompletionResult> {
  const envModel = process.env.GROQ_MODEL?.trim();
  const candidates = Array.from(
    new Set(
      [envModel, cachedWorkingModel, ...CANDIDATE_GROQ_MODELS].filter(
        (m): m is string => Boolean(m)
      )
    )
  );

  let lastError: Error = new Error('Nenhum modelo Groq disponível.');

  for (const model of candidates) {
    const isReasoningGptOss = model.startsWith('openai/gpt-oss');
    const payload: Record<string, unknown> = {
      model,
      temperature: opts.temperature ?? 0.25,
      max_tokens: isReasoningGptOss
        ? Math.max(opts.maxTokens ?? 1200, 1200)
        : (opts.maxTokens ?? 780),
      messages: [
        { role: 'system', content: opts.systemPrompt },
        { role: 'user', content: opts.userPrompt },
      ],
    };

    if (opts.jsonMode) {
      payload.response_format = { type: 'json_object' };
    }
    if (isReasoningGptOss) {
      payload.reasoning_effort = 'low';
    }

    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 14_000),
    });

    if (res.status === 404 || res.status === 400) {
      lastError = new Error(`Groq HTTP ${res.status} (${model})`);
      if (cachedWorkingModel === model) {
        cachedWorkingModel = null;
      }
      continue;
    }

    if (!res.ok) {
      throw new Error(`Groq HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = data.choices?.[0]?.message?.content?.trim();
    if (!raw) {
      lastError = new Error(`Resposta vazia do Groq (${model})`);
      continue;
    }

    cachedWorkingModel = model;
    return {
      content: stripThinkTags(raw),
      model,
    };
  }

  throw lastError;
}
