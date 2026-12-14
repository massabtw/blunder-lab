import type { MoveClassification } from '@/lib/chess/types';

export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'brilliant'
  | 'puzzle-success'
  | 'puzzle-error';

const SOUND_STORAGE_KEY = 'blunderlab:sound:v1';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

export function loadSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

function scheduleTone(
  ctx: AudioContext,
  startOffset: number,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(40, freqEnd),
    now + durationSec
  );

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

export function playChessSound(
  kind: ChessSoundKind,
  enabled = true
): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (kind) {
      case 'move':
        scheduleTone(ctx, 0, 210, 115, 0.055, 'triangle', 0.14);
        break;
      case 'capture':
        scheduleTone(ctx, 0, 175, 75, 0.075, 'sawtooth', 0.11);
        scheduleTone(ctx, 0.005, 320, 140, 0.05, 'triangle', 0.12);
        break;
      case 'castle':
        scheduleTone(ctx, 0, 220, 120, 0.048, 'triangle', 0.13);
        scheduleTone(ctx, 0.085, 250, 130, 0.052, 'triangle', 0.13);
        break;
      case 'check':
        scheduleTone(ctx, 0, 620, 420, 0.11, 'sine', 0.13);
        scheduleTone(ctx, 0.01, 260, 140, 0.07, 'triangle', 0.09);
        break;
      case 'brilliant':
        scheduleTone(ctx, 0, 587.33, 587.33, 0.075, 'sine', 0.1);
        scheduleTone(ctx, 0.055, 739.99, 739.99, 0.075, 'sine', 0.1);
        scheduleTone(ctx, 0.11, 880, 880, 0.11, 'sine', 0.11);
        scheduleTone(ctx, 0.165, 1174.66, 1174.66, 0.17, 'triangle', 0.09);
        break;
      case 'puzzle-success':
        scheduleTone(ctx, 0, 523.25, 523.25, 0.08, 'sine', 0.1);
        scheduleTone(ctx, 0.075, 659.25, 659.25, 0.08, 'sine', 0.11);
        scheduleTone(ctx, 0.15, 783.99, 783.99, 0.14, 'sine', 0.12);
        break;
      case 'puzzle-error':
        scheduleTone(ctx, 0, 210, 150, 0.14, 'triangle', 0.14);
        break;
    }
  } catch {
    // Ignore audio errors when blocked by autoplay policy
  }
}

export function soundKindForMove(move: {
  san?: string;
  captured?: string;
  isCheck?: boolean;
  classification?: MoveClassification;
}): ChessSoundKind {
  if (move.classification === 'brilliant') {
    return 'brilliant';
  }
  if (move.isCheck || move.san?.endsWith('+') || move.san?.endsWith('#')) {
    return 'check';
  }
  if (move.san === 'O-O' || move.san === 'O-O-O') {
    return 'castle';
  }
  if (move.captured || move.san?.includes('x')) {
    return 'capture';
  }
  return 'move';
}
