'use client';

import React, { useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import type {
  CoachRequest,
  CoachResponse,
  MoveClassification,
} from '@/lib/chess/types';

interface CoachPanelProps {
  cacheKey: string;
  request: CoachRequest | null;
  severity?: MoveClassification;
  buttonLabel?: string;
}

const SEVERITY_ACCENT: Record<MoveClassification, string> = {
  brilliant: 'border-cyan-400/45 shadow-[0_0_24px_-10px_rgba(34,211,238,0.4)]',
  great: 'border-blue-400/35',
  book: 'border-amber-700/35',
  best: 'border-emerald-500/30',
  good: 'border-zinc-800',
  inaccuracy: 'border-sky-500/30',
  mistake: 'border-amber-500/35',
  blunder: 'border-red-500/35',
};

export function CoachPanel({
  cacheKey,
  request,
  severity = 'mistake',
  buttonLabel = 'Explicar com Coach',
}: CoachPanelProps) {
  const [cache, setCache] = useState<Record<string, CoachResponse>>({});
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!request) return null;

  const activeResponse = cache[cacheKey] ?? null;
  const isLoading = loadingKey === cacheKey;

  async function handleExplain() {
    if (!request || activeResponse || isLoading) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoadingKey(cacheKey);
    setError(null);

    try {
      const res = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      const data = (await res.json()) as CoachResponse & { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Não foi possível gerar a explicação.');
        return;
      }
      setCache((prev) => ({
        ...prev,
        [cacheKey]: data,
      }));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError('Falha ao consultar o Coach Tático.');
    } finally {
      setLoadingKey((curr) => (curr === cacheKey ? null : curr));
    }
  }

  return (
    <div className="space-y-2">
      {!activeResponse ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleExplain}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:bg-zinc-800 disabled:opacity-50"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            )}
            {isLoading ? 'Gerando explicação...' : buttonLabel}
          </button>
          {error && <span className="text-[11px] text-red-400">{error}</span>}
        </div>
      ) : (
        <div
          className={`rounded-md border bg-zinc-950/90 p-2.5 text-xs leading-relaxed text-zinc-300 ${SEVERITY_ACCENT[severity]}`}
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-emerald-400">
              <Sparkles className="h-3 w-3" />
              Coach Tático
            </span>
            <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {activeResponse.source === 'groq'
                ? `Groq · ${activeResponse.model ?? 'IA'}`
                : 'Modo Heurístico'}
            </span>
          </div>
          <p className="whitespace-pre-line text-zinc-200">
            {activeResponse.explanation}
          </p>
          {activeResponse.citations && activeResponse.citations.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1 border-t border-zinc-800/70 pt-2">
              {activeResponse.citations.map((c, idx) => (
                <span
                  key={`${c.section}-${c.page}-${idx}`}
                  title={c.excerpt}
                  className="rounded border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
                >
                  FCO · {c.section} · p. {c.page}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
