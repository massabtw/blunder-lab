'use client';

import { Chess } from 'chess.js';
import { buildGameAnalysis } from '@/lib/chess/accuracy';
import { selectCriticalCandidateIndices } from '@/lib/chess/brilliant';
import { pvUciToSan, uciToSan } from '@/lib/chess/pgn';
import type {
  ColorSide,
  EngineEval,
  GameAnalysis,
  ParsedGame,
} from '@/lib/chess/types';
import {
  buildMultiPvLines,
  mergeMultiPvParsedLine,
  parseUciInfoLine,
  type MultiPvLine,
  type ParsedInfoLine,
} from './uciParser';

export type { MultiPvLine };

export interface AnalyzeGameOptions {
  depth?: number;
  signal?: AbortSignal;
  onProgress?: (current: number, total: number) => void;
}

export interface AnalyzeMultiPvOptions {
  depth?: number;
  multiPv?: 1 | 2 | 3;
  signal?: AbortSignal;
  onUpdate?: (lines: MultiPvLine[], depth: number) => void;
}

function getTerminalEval(fen: string): EngineEval | null {
  try {
    const chess = new Chess(fen);
    if (!chess.isGameOver()) return null;

    if (chess.isCheckmate()) {
      const turn = chess.turn() as ColorSide;
      // Side to move is checkmated -> the opposite side delivered mate.
      return {
        cp: null,
        mate: turn === 'w' ? -1 : 1,
        depth: 0,
        bestMoveUci: '',
        bestMoveSan: '',
        pvUci: [],
        pvSan: [],
      };
    }

    return {
      cp: 0,
      mate: null,
      depth: 0,
      bestMoveUci: '',
      bestMoveSan: '',
      pvUci: [],
      pvSan: [],
    };
  } catch {
    return null;
  }
}

export class StockfishClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private lineListeners = new Set<(line: string) => void>();
  private queue: Promise<void> = Promise.resolve();
  private currentMultiPv = 1;

  private spawnWorker(): Promise<void> {
    if (this.readyPromise && this.worker) {
      return this.readyPromise;
    }

    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
      return Promise.reject(
        new Error('Web Workers não estão disponíveis neste ambiente.')
      );
    }

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const worker = new Worker('/stockfish/stockfish-19-lite-single.js');
      this.worker = worker;

      let uciOk = false;
      let settled = false;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.dispose();
          reject(new Error('Tempo esgotado ao inicializar Stockfish WASM.'));
        }
      }, 25_000);

      const handleLine = (line: string) => {
        if (line === 'uciok' && !uciOk) {
          uciOk = true;
          worker.postMessage('setoption name Threads value 1');
          worker.postMessage('setoption name Hash value 32');
          worker.postMessage('isready');
          return;
        }
        if (line === 'readyok' && uciOk && !settled) {
          settled = true;
          window.clearTimeout(timeout);
          this.lineListeners.delete(handleLine);
          resolve();
        }
      };

      this.lineListeners.add(handleLine);

      worker.onmessage = (event: MessageEvent<unknown>) => {
        const raw = typeof event.data === 'string' ? event.data : String(event.data ?? '');
        const lines = raw.split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          for (const listener of this.lineListeners) {
            listener(trimmed);
          }
        }
      };

      worker.onerror = (err) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          this.dispose();
          reject(
            new Error(
              err.message || 'Erro ao carregar o Web Worker do Stockfish.'
            )
          );
        }
      };

      worker.postMessage('uci');
    });

    return this.readyPromise;
  }

  private sendCommand(cmd: string): void {
    this.worker?.postMessage(cmd);
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async setMultiPv(count: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (!this.worker || this.currentMultiPv === count) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        this.lineListeners.delete(onReady);
        signal?.removeEventListener('abort', onAbort);
        window.clearTimeout(timer);
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      };

      const onReady = (line: string) => {
        if (line === 'readyok' && !settled) {
          settled = true;
          this.currentMultiPv = count;
          cleanup();
          resolve();
        }
      };

      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        this.currentMultiPv = count;
        cleanup();
        resolve();
      }, 3000);

      signal?.addEventListener('abort', onAbort, { once: true });
      this.lineListeners.add(onReady);
      this.sendCommand(`setoption name MultiPV value ${count}`);
      this.sendCommand('isready');
    });
  }

  private drainStop(reason: unknown, reject: (err: unknown) => void): void {
    this.sendCommand('stop');

    let drained = false;
    const drainTimer = window.setTimeout(() => {
      if (drained) return;
      drained = true;
      this.lineListeners.delete(onDrain);
      this.dispose();
      reject(reason);
    }, 450);

    const onDrain = (line: string) => {
      if (line.startsWith('bestmove ') && !drained) {
        drained = true;
        window.clearTimeout(drainTimer);
        this.lineListeners.delete(onDrain);
        reject(reason);
      }
    };

    this.lineListeners.add(onDrain);
  }

  private evaluateSingleInternal(
    fen: string,
    depth: number,
    signal?: AbortSignal
  ): Promise<EngineEval> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    }

    const terminal = getTerminalEval(fen);
    if (terminal) {
      return Promise.resolve(terminal);
    }

    return new Promise<EngineEval>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Motor Stockfish não inicializado.'));
        return;
      }

      const turn: ColorSide = fen.split(' ')[1] === 'b' ? 'b' : 'w';
      const perspectiveSign = turn === 'b' ? -1 : 1;

      let latestExact: ParsedInfoLine | null = null;
      let latestFallback: ParsedInfoLine | null = null;
      let finished = false;

      const cleanup = () => {
        this.lineListeners.delete(onLine);
        signal?.removeEventListener('abort', onAbort);
        window.clearTimeout(safetyTimeout);
      };

      const stopAndDrain = (reason: unknown) => {
        if (finished) return;
        finished = true;
        cleanup();
        this.drainStop(reason, reject);
      };

      const onAbort = () => {
        stopAndDrain(new DOMException('Aborted', 'AbortError'));
      };

      const safetyTimeout = window.setTimeout(() => {
        stopAndDrain(new Error('Tempo limite excedido ao analisar posição.'));
      }, 20_000);

      const onLine = (line: string) => {
        if (finished) return;

        const info = parseUciInfoLine(line);
        if (info) {
          if (!info.isBound) {
            if (!latestExact || info.depth >= latestExact.depth) {
              latestExact = info;
            }
          } else if (!latestFallback || info.depth >= latestFallback.depth) {
            latestFallback = info;
          }
          return;
        }

        if (line.startsWith('bestmove ')) {
          finished = true;
          cleanup();

          const parts = line.split(/\s+/);
          const rawBest = parts[1] && parts[1] !== '(none)' ? parts[1] : '';
          const bestInfo = latestExact ?? latestFallback;

          const pvUci =
            bestInfo && bestInfo.pv.length > 0
              ? bestInfo.pv
              : rawBest
                ? [rawBest]
                : [];
          const bestMoveUci = rawBest || pvUci[0] || '';

          const cp =
            bestInfo?.cp !== null && bestInfo?.cp !== undefined
              ? bestInfo.cp * perspectiveSign
              : null;
          const mate =
            bestInfo?.mate !== null && bestInfo?.mate !== undefined
              ? bestInfo.mate * perspectiveSign
              : null;

          resolve({
            cp,
            mate,
            depth: bestInfo?.depth ?? depth,
            bestMoveUci,
            bestMoveSan: bestMoveUci ? uciToSan(fen, bestMoveUci) : '',
            pvUci,
            pvSan: pvUci.length > 0 ? pvUciToSan(fen, pvUci, 6) : [],
          });
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      this.lineListeners.add(onLine);

      this.sendCommand(`position fen ${fen}`);
      this.sendCommand(`go depth ${depth}`);
    });
  }

  private evaluateMultiPvInternal(
    fen: string,
    depth: number,
    multiPv: number,
    signal?: AbortSignal,
    onUpdate?: (lines: MultiPvLine[], currentDepth: number) => void
  ): Promise<MultiPvLine[]> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    }

    const terminal = getTerminalEval(fen);
    if (terminal) {
      onUpdate?.([], 0);
      return Promise.resolve([]);
    }

    return new Promise<MultiPvLine[]>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Motor Stockfish não inicializado.'));
        return;
      }

      const exactByRank = new Map<number, ParsedInfoLine>();
      const fallbackByRank = new Map<number, ParsedInfoLine>();
      let finished = false;
      let lastEmittedDepth = 0;

      const cleanup = () => {
        this.lineListeners.delete(onLine);
        signal?.removeEventListener('abort', onAbort);
        window.clearTimeout(safetyTimeout);
      };

      const stopAndDrain = (reason: unknown) => {
        if (finished) return;
        finished = true;
        cleanup();
        this.drainStop(reason, reject);
      };

      const onAbort = () => {
        stopAndDrain(new DOMException('Aborted', 'AbortError'));
      };

      const safetyTimeout = window.setTimeout(() => {
        stopAndDrain(new Error('Tempo limite excedido ao analisar linhas Multi-PV.'));
      }, 25_000);

      const onLine = (line: string) => {
        if (finished) return;

        const info = parseUciInfoLine(line);
        if (info) {
          mergeMultiPvParsedLine(exactByRank, fallbackByRank, info, multiPv);

          if (
            onUpdate &&
            info.depth >= 8 &&
            !info.isBound &&
            (info.multipv === multiPv || info.depth > lastEmittedDepth)
          ) {
            const snapshot = buildMultiPvLines(
              fen,
              exactByRank,
              fallbackByRank,
              undefined,
              multiPv
            );
            if (snapshot.length > 0) {
              lastEmittedDepth = Math.max(lastEmittedDepth, info.depth);
              onUpdate(snapshot, info.depth);
            }
          }
          return;
        }

        if (line.startsWith('bestmove ')) {
          finished = true;
          cleanup();

          const parts = line.split(/\s+/);
          const rawBest = parts[1] && parts[1] !== '(none)' ? parts[1] : undefined;
          const lines = buildMultiPvLines(
            fen,
            exactByRank,
            fallbackByRank,
            rawBest,
            multiPv
          );
          onUpdate?.(lines, lines[0]?.depth ?? depth);
          resolve(lines);
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      this.lineListeners.add(onLine);

      this.sendCommand(`position fen ${fen}`);
      this.sendCommand(`go depth ${depth}`);
    });
  }

  public async evaluatePosition(
    fen: string,
    depth = 12,
    signal?: AbortSignal
  ): Promise<EngineEval> {
    return this.runSerialized(async () => {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      await this.spawnWorker();
      await this.setMultiPv(1, signal);
      return this.evaluateSingleInternal(fen, depth, signal);
    });
  }

  public async analyzePositionMultiPV(
    fen: string,
    options: AnalyzeMultiPvOptions = {}
  ): Promise<MultiPvLine[]> {
    const depth = options.depth ?? 14;
    const multiPv = options.multiPv ?? 3;
    const { signal, onUpdate } = options;

    return this.runSerialized(async () => {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      await this.spawnWorker();
      await this.setMultiPv(multiPv, signal);
      return this.evaluateMultiPvInternal(fen, depth, multiPv, signal, onUpdate);
    });
  }

  public async analyzeGame(
    parsedGame: ParsedGame,
    options: AnalyzeGameOptions = {}
  ): Promise<GameAnalysis> {
    const depth = options.depth ?? 12;
    const { signal, onProgress } = options;

    return this.runSerialized(async () => {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      await this.spawnWorker();
      await this.setMultiPv(1, signal);
      this.sendCommand('ucinewgame');

      const fens: string[] = [
        parsedGame.moves[0]?.fenBefore ?? parsedGame.initialFen,
        ...parsedGame.moves.map((m) => m.fenAfter),
      ];

      const total = fens.length;
      const positions: EngineEval[] = [];

      for (let i = 0; i < total; i += 1) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const evalResult = await this.evaluateSingleInternal(
          fens[i],
          depth,
          signal
        );
        positions.push(evalResult);
        onProgress?.(i + 1, total);
      }

      const candidateIndices = selectCriticalCandidateIndices(parsedGame, positions);
      const secondBestByPly = new Map<number, EngineEval>();

      if (candidateIndices.length > 0 && depth >= 8) {
        const checkDepth = Math.min(depth, 10);
        try {
          await this.setMultiPv(2, signal);
          for (const idx of candidateIndices) {
            if (signal?.aborted) {
              throw new DOMException('Aborted', 'AbortError');
            }
            const move = parsedGame.moves[idx];
            const lines = await this.evaluateMultiPvInternal(
              fens[idx],
              checkDepth,
              2,
              signal
            );
            const secondLine = lines.find((line) => line.rank === 2);
            if (secondLine) {
              secondBestByPly.set(move.ply, {
                cp: secondLine.cp,
                mate: secondLine.mate,
                depth: secondLine.depth,
                bestMoveUci: secondLine.bestMoveUci,
                bestMoveSan: secondLine.bestMoveSan,
                pvUci: secondLine.pvUci,
                pvSan: secondLine.pvSan,
              });
            }
          }
        } finally {
          if (!signal?.aborted) {
            await this.setMultiPv(1, signal).catch(() => undefined);
          }
        }
      }

      return buildGameAnalysis(parsedGame, positions, depth, { secondBestByPly });
    });
  }

  public dispose(): void {
    this.lineListeners.clear();
    if (this.worker) {
      try {
        this.worker.postMessage('quit');
        this.worker.terminate();
      } catch {
        // Ignore worker cleanup errors
      }
      this.worker = null;
    }
    this.readyPromise = null;
    this.currentMultiPv = 1;
  }
}

let sharedClient: StockfishClient | null = null;

export function getStockfishClient(): StockfishClient {
  if (!sharedClient) {
    sharedClient = new StockfishClient();
  }
  return sharedClient;
}
