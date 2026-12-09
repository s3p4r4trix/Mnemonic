import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { GameMode } from '../models/game-mode.model';
import {
  bucketScoreForRun,
  parsePercentileSummary,
  PERCENTILE_E2E_URL_STORAGE_KEY,
  PERCENTILE_ENABLED_STORAGE_KEY,
  PERCENTILE_TIMEOUT_MS,
  PercentileRunKind,
  PercentileSummary,
  SubmitPercentileRunInput,
} from '../models/percentile.model';

/**
 * Production Cloudflare Worker origin for anonymized percentile aggregation.
 */
export const PERCENTILE_API_BASE_URL: string = 'https://mnemonic-api.s3p4r4trix.workers.dev';

const DISTRIBUTION_CACHE_TTL_MS = 30_000;
const LOCAL_TEST_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

export function resolveDefaultPercentileApiBaseUrl(): string {
  try {
    if (
      typeof location !== 'undefined' &&
      (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
    ) {
      if (typeof localStorage !== 'undefined') {
        const override = localStorage.getItem(PERCENTILE_E2E_URL_STORAGE_KEY)?.trim() ?? '';
        if (LOCAL_TEST_URL_RE.test(override)) {
          return override;
        }
      }
      // Never send local dev or E2E test runs to the production Worker.
      return '';
    }
  } catch {
    // Ignore storage access errors
  }
  return PERCENTILE_API_BASE_URL.replace(/\/+$/, '');
}

export const PERCENTILE_API_BASE_URL_TOKEN = new InjectionToken<string>(
  'PERCENTILE_API_BASE_URL_TOKEN',
  {
    providedIn: 'root',
    factory: resolveDefaultPercentileApiBaseUrl,
  }
);

interface CachedDistribution {
  readonly summary: PercentileSummary;
  readonly fetchedAt: number;
}

export interface PercentileLookupQuery {
  readonly runKind: PercentileRunKind;
  readonly mode: GameMode;
  readonly dateKeyOrAll: string;
  readonly score?: number | null;
}

@Injectable({
  providedIn: 'root',
})
export class PercentileService {
  readonly #configuredBaseUrl = inject(PERCENTILE_API_BASE_URL_TOKEN).replace(/\/+$/, '');
  readonly #enabled = signal<boolean>(this.#loadEnabled());
  readonly #lastRunResult = signal<PercentileSummary | null>(null);
  readonly #distributions = signal<Record<string, CachedDistribution>>({});
  readonly #inFlight = new Map<string, Promise<PercentileSummary | null>>();
  #submissionToken = 0;

  readonly enabled = this.#enabled.asReadonly();
  readonly lastRunResult = this.#lastRunResult.asReadonly();
  readonly isConfigured = computed(() => this.#configuredBaseUrl.length > 0);
  readonly isActive = computed(() => this.isConfigured() && this.#enabled());

  /**
   * Enables or disables anonymous score sharing and clears cached remote state when disabled.
   */
  setEnabled(enabled: boolean): void {
    this.#enabled.set(enabled);
    this.#saveEnabled(enabled);
    if (!enabled) {
      this.#submissionToken++;
      this.#lastRunResult.set(null);
      this.#distributions.set({});
      this.#inFlight.clear();
    }
  }

  /**
   * Clears the transient post-run percentile readout before a new run starts.
   */
  clearLastRunResult(): void {
    this.#submissionToken++;
    this.#lastRunResult.set(null);
  }

  /**
   * Reads the latest cached distribution for a given Stats tab and optional user score.
   */
  cachedDistributionFor(query: PercentileLookupQuery): PercentileSummary | null {
    if (!this.isActive()) return null;
    const key = this.#cacheKey(query);
    return this.#distributions()[key]?.summary ?? null;
  }

  /**
   * Fire-and-forget submission of a completed ranked, daily, or Span Test run.
   * Never throws or blocks local stats persistence when offline or timed out.
   */
  submitCompletedRun(input: SubmitPercentileRunInput): Promise<void> {
    const token = ++this.#submissionToken;
    this.#lastRunResult.set(null);

    if (!this.isActive() || typeof fetch !== 'function') {
      return Promise.resolve();
    }

    return this.#postRun(input, token);
  }

  /**
   * Loads global distribution data for Stats tabs, silently returning null when offline or disabled.
   */
  async loadDistribution(query: PercentileLookupQuery): Promise<PercentileSummary | null> {
    if (!this.isActive() || typeof fetch !== 'function') {
      return null;
    }

    const key = this.#cacheKey(query);
    const cached = this.#distributions()[key];
    if (cached && Date.now() - cached.fetchedAt < DISTRIBUTION_CACHE_TTL_MS) {
      return cached.summary;
    }

    const existing = this.#inFlight.get(key);
    if (existing) {
      return existing;
    }

    const promise = this.#fetchDistribution(query, key).finally(() => {
      this.#inFlight.delete(key);
    });
    this.#inFlight.set(key, promise);
    return promise;
  }

  async #postRun(input: SubmitPercentileRunInput, token: number): Promise<void> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), PERCENTILE_TIMEOUT_MS) : null;

    try {
      const response = await fetch(`${this.#configuredBaseUrl}/v1/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Workers deployed before Decoys were removed still require usedDecoys; drop it once every Worker accepts its absence.
        body: JSON.stringify({ ...input, usedDecoys: false }),
        signal: controller?.signal,
        keepalive: true,
      });
      if (!response.ok) return;

      const parsed = parsePercentileSummary(await response.json());
      if (!parsed || token !== this.#submissionToken || !this.isActive()) return;

      this.#lastRunResult.set(parsed);
      const cacheKey = this.#cacheKey({
        runKind: parsed.runKind,
        mode: parsed.mode,
        dateKeyOrAll: parsed.dateKeyOrAll,
        score: input.runKind === 'span-test' ? input.convergedSpan : input.score,
      });
      this.#storeCachedDistribution(cacheKey, parsed);
    } catch {
      // Silent degradation when offline, timed out, or unreachable
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  async #fetchDistribution(
    query: PercentileLookupQuery,
    cacheKey: string
  ): Promise<PercentileSummary | null> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), PERCENTILE_TIMEOUT_MS) : null;

    try {
      const params = new URLSearchParams({
        runKind: query.runKind,
        mode: query.mode,
        dateKeyOrAll: query.dateKeyOrAll,
      });
      if (query.score !== null && query.score !== undefined && Number.isFinite(query.score)) {
        params.set('score', String(query.score));
      }

      const response = await fetch(`${this.#configuredBaseUrl}/v1/percentiles?${params.toString()}`, {
        method: 'GET',
        signal: controller?.signal,
      });
      if (!response.ok) return null;

      const parsed = parsePercentileSummary(await response.json());
      if (!parsed || !this.isActive()) return null;

      this.#storeCachedDistribution(cacheKey, parsed);
      return parsed;
    } catch {
      return null;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  #storeCachedDistribution(key: string, summary: PercentileSummary): void {
    this.#distributions.update(prev => ({
      ...prev,
      [key]: { summary, fetchedAt: Date.now() },
    }));
  }

  #cacheKey(query: PercentileLookupQuery): string {
    const bucket =
      query.score !== null && query.score !== undefined && Number.isFinite(query.score)
        ? bucketScoreForRun(query.runKind, query.score)
        : 'none';
    return `${query.runKind}|${query.mode}|${query.dateKeyOrAll}|${bucket}`;
  }

  #loadEnabled(): boolean {
    try {
      if (typeof localStorage === 'undefined') return true;
      return localStorage.getItem(PERCENTILE_ENABLED_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  }

  #saveEnabled(enabled: boolean): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PERCENTILE_ENABLED_STORAGE_KEY, String(enabled));
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }
}
