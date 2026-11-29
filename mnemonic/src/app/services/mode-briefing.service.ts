import { computed, Injectable, signal } from '@angular/core';
import {
  BRIEFING_TOPIC_IDS,
  BriefingTopicId,
  isBriefingTopicId,
  MODE_BRIEFINGS_STORAGE_KEY,
} from '../models/mode-briefing.model';

interface PersistedBriefingsV1 {
  readonly version: 1;
  readonly dismissed: Partial<Record<BriefingTopicId, true>>;
}

@Injectable({
  providedIn: 'root',
})
export class ModeBriefingService {
  readonly #dismissed = signal<ReadonlySet<BriefingTopicId>>(this.#load());

  readonly dismissedTopics = this.#dismissed.asReadonly();
  readonly hasDismissedAny = computed(() => this.#dismissed().size > 0);

  /**
   * Returns true if the player chose not to see this topic's pre-run briefing again.
   */
  isDismissed(topic: BriefingTopicId): boolean {
    return this.#dismissed().has(topic);
  }

  /**
   * Marks a topic's briefing as dismissed and persists the preference.
   */
  dismiss(topic: BriefingTopicId): void {
    const next = new Set(this.#dismissed());
    if (next.has(topic)) return;
    next.add(topic);
    this.#dismissed.set(next);
    this.#save(next);
  }

  /**
   * Dismisses every mode briefing at once.
   */
  dismissAll(): void {
    const next = new Set<BriefingTopicId>(BRIEFING_TOPIC_IDS);
    this.#dismissed.set(next);
    this.#save(next);
  }

  /**
   * Clears all dismissed briefings so first-run explanations appear again.
   */
  resetBriefings(): void {
    this.#dismissed.set(new Set());
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }

  #load(): ReadonlySet<BriefingTopicId> {
    try {
      if (typeof localStorage === 'undefined') return new Set();
      const raw = localStorage.getItem(MODE_BRIEFINGS_STORAGE_KEY);
      if (!raw) return new Set();
      return this.#parse(JSON.parse(raw));
    } catch {
      return new Set();
    }
  }

  #parse(value: unknown): ReadonlySet<BriefingTopicId> {
    if (!value || typeof value !== 'object') return new Set();
    const obj = value as Record<string, unknown>;
    if (obj['version'] !== 1) return new Set();
    const rawDismissed = obj['dismissed'];
    if (!rawDismissed || typeof rawDismissed !== 'object') return new Set();

    const parsed = new Set<BriefingTopicId>();
    for (const [key, flag] of Object.entries(rawDismissed as Record<string, unknown>)) {
      if (flag === true && isBriefingTopicId(key)) {
        parsed.add(key);
      }
    }
    return parsed;
  }

  #save(topics: ReadonlySet<BriefingTopicId>): void {
    const dismissed: Partial<Record<BriefingTopicId, true>> = {};
    for (const topic of topics) {
      dismissed[topic] = true;
    }
    const payload: PersistedBriefingsV1 = {
      version: 1,
      dismissed,
    };
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MODE_BRIEFINGS_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }
}
