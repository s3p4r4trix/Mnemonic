import { DailyDateKey, RoundOutcome } from '../models/daily.model';
import { GAME_MODE_CONFIGS, GAME_MODE_IDS, GameMode } from '../models/game-mode.model';
import { SPEED_PRESET_CONFIGS, SpeedPreset, isSpeedPreset } from '../models/speed-preset.model';
import { formatRoundOutcomes, isValidDateKey } from './daily-rng';

export const CHALLENGE_QUERY_PARAM = 'c';
export const CANONICAL_APP_URL = 'https://s3p4r4trix.github.io/Mnemonic/';

const MAX_CHALLENGE_SCORE = 1_000_000;
const MAX_CHALLENGE_LEVEL = 1_000;
const MAX_CHALLENGE_SPAN = 1_000;
const VALID_MODE_SET = new Set<GameMode>(GAME_MODE_IDS);

export type ChallengeTarget =
  | {
      readonly kind: 'ranked';
      readonly mode: GameMode;
      readonly speed: SpeedPreset;
      readonly decoys: boolean;
      readonly score: number;
      readonly level: number;
      readonly maxSpan: number;
    }
  | {
      readonly kind: 'daily';
      readonly date: DailyDateKey;
      readonly score: number;
      readonly level: number;
      readonly maxSpan: number;
    };

export interface ChallengeComparison {
  readonly status: 'beat' | 'tied' | 'short';
  readonly delta: number;
  readonly targetScore: number;
}

export interface RankedShareInput {
  readonly mode: GameMode;
  readonly speed: SpeedPreset;
  readonly decoys: boolean;
  readonly score: number;
  readonly level: number;
  readonly maxSpan: number;
  readonly roundOutcomes: readonly RoundOutcome[];
  readonly baseUrl?: string;
}

function clampNonNegInt(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

function parseBoundedInt(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

export function resolveAppShareBaseUrl(href?: string): string {
  const candidate =
    href ?? (typeof window !== 'undefined' && window.location?.href ? window.location.href : null);
  if (!candidate) return CANONICAL_APP_URL;

  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return CANONICAL_APP_URL;
    }
    url.search = '';
    url.hash = '';
    if (url.pathname.endsWith('/index.html')) {
      url.pathname = url.pathname.slice(0, -'index.html'.length);
    }
    return url.toString();
  } catch {
    return CANONICAL_APP_URL;
  }
}

export function encodeChallengeToken(target: ChallengeTarget): string {
  const score = clampNonNegInt(target.score, MAX_CHALLENGE_SCORE);
  const level = Math.max(1, clampNonNegInt(target.level, MAX_CHALLENGE_LEVEL));
  const maxSpan = clampNonNegInt(target.maxSpan, MAX_CHALLENGE_SPAN);

  if (target.kind === 'daily') {
    return `d.${target.date}.${score}.${level}.${maxSpan}`;
  }
  const decoysFlag = target.decoys ? '1' : '0';
  return `r.${target.mode}.${target.speed}.${decoysFlag}.${score}.${level}.${maxSpan}`;
}

export function parseChallengeToken(raw: string | null | undefined): ChallengeTarget | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80) return null;

  const parts = trimmed.split('.');
  if (parts[0] === 'r') {
    if (parts.length !== 7) return null;
    const [, modeRaw, speedRaw, decoysRaw, scoreRaw, levelRaw, spanRaw] = parts;
    if (!VALID_MODE_SET.has(modeRaw as GameMode)) return null;
    if (!isSpeedPreset(speedRaw)) return null;
    if (decoysRaw !== '0' && decoysRaw !== '1') return null;
    const score = parseBoundedInt(scoreRaw, 0, MAX_CHALLENGE_SCORE);
    const level = parseBoundedInt(levelRaw, 1, MAX_CHALLENGE_LEVEL);
    const maxSpan = parseBoundedInt(spanRaw, 0, MAX_CHALLENGE_SPAN);
    if (score === null || level === null || maxSpan === null) return null;

    return {
      kind: 'ranked',
      mode: modeRaw as GameMode,
      speed: speedRaw,
      decoys: decoysRaw === '1',
      score,
      level,
      maxSpan,
    };
  }

  if (parts[0] === 'd') {
    if (parts.length !== 5) return null;
    const [, dateRaw, scoreRaw, levelRaw, spanRaw] = parts;
    if (!isValidDateKey(dateRaw)) return null;
    const score = parseBoundedInt(scoreRaw, 0, MAX_CHALLENGE_SCORE);
    const level = parseBoundedInt(levelRaw, 1, MAX_CHALLENGE_LEVEL);
    const maxSpan = parseBoundedInt(spanRaw, 0, MAX_CHALLENGE_SPAN);
    if (score === null || level === null || maxSpan === null) return null;

    return {
      kind: 'daily',
      date: dateRaw,
      score,
      level,
      maxSpan,
    };
  }

  return null;
}

export function parseChallengeFromSearch(search: string): ChallengeTarget | null {
  try {
    const params = new URLSearchParams(search);
    return parseChallengeToken(params.get(CHALLENGE_QUERY_PARAM));
  } catch {
    return null;
  }
}

export function buildChallengeUrl(target: ChallengeTarget, baseUrl?: string): string {
  const url = new URL(baseUrl ?? resolveAppShareBaseUrl());
  url.search = '';
  url.hash = '';
  url.searchParams.set(CHALLENGE_QUERY_PARAM, encodeChallengeToken(target));
  return url.toString();
}

export function compareScoreToChallenge(
  score: number,
  target: ChallengeTarget
): ChallengeComparison {
  const safeScore = clampNonNegInt(score, MAX_CHALLENGE_SCORE);
  const diff = safeScore - target.score;
  if (diff > 0) {
    return { status: 'beat', delta: diff, targetScore: target.score };
  }
  if (diff === 0) {
    return { status: 'tied', delta: 0, targetScore: target.score };
  }
  return { status: 'short', delta: Math.abs(diff), targetScore: target.score };
}

export function buildRankedShareText(input: RankedShareInput): string {
  const modeLabel = GAME_MODE_CONFIGS[input.mode].label;
  const speedLabel = SPEED_PRESET_CONFIGS[input.speed].label;
  const score = clampNonNegInt(input.score, MAX_CHALLENGE_SCORE);
  const level = Math.max(1, clampNonNegInt(input.level, MAX_CHALLENGE_LEVEL));
  const maxSpan = clampNonNegInt(input.maxSpan, MAX_CHALLENGE_SPAN);
  const challengeUrl = buildChallengeUrl(
    {
      kind: 'ranked',
      mode: input.mode,
      speed: input.speed,
      decoys: input.decoys,
      score,
      level,
      maxSpan,
    },
    input.baseUrl
  );

  const header = input.decoys
    ? `Mnemonic ${modeLabel} · ${speedLabel} · Decoys`
    : `Mnemonic ${modeLabel} · ${speedLabel}`;
  const strip = formatRoundOutcomes(input.roundOutcomes);
  const lines = [header];
  if (strip.length > 0) {
    lines.push(strip);
  }
  lines.push(`Score: ${score} · Lvl ${level} · Span ${maxSpan}`);
  lines.push(`Can you beat it? ${challengeUrl}`);
  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<'copied' | 'error'> {
  if (!text) return 'error';
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      return 'error';
    }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'error';
  }
}

export function isMobileNativeShareSupported(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return Boolean(window.matchMedia('(pointer: coarse)')?.matches);
}

export async function shareChallengeText(
  text: string
): Promise<'shared' | 'cancelled' | 'error'> {
  if (!text || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'error';
  }
  try {
    await navigator.share({
      title: 'Mnemonic Trainer',
      text,
    });
    return 'shared';
  } catch (error) {
    if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
      return 'cancelled';
    }
    return 'error';
  }
}
