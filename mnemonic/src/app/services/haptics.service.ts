import { Injectable, signal } from '@angular/core';

export const HAPTICS_STORAGE_KEY = 'mnemonic:haptics';
export const HAPTIC_TAP_MS = 12;
export const HAPTIC_ROUND_CLEARED_PATTERN: readonly number[] = [18, 35, 24];
export const HAPTIC_ERROR_PATTERN: readonly number[] = [35, 45, 55];

@Injectable({
  providedIn: 'root',
})
export class HapticsService {
  readonly supported = signal<boolean>(this.#detectSupport());
  readonly #enabled = signal<boolean>(this.#loadEnabled());
  readonly enabled = this.#enabled.asReadonly();

  toggle(): void {
    const next = !this.#enabled();
    this.setEnabled(next);
    if (next) {
      this.playTap();
    }
  }

  setEnabled(enabled: boolean): void {
    this.#enabled.set(enabled);
    this.#saveEnabled(enabled);
  }

  playTap(): void {
    this.#vibrate(HAPTIC_TAP_MS);
  }

  playRoundCleared(): void {
    this.#vibrate(HAPTIC_ROUND_CLEARED_PATTERN);
  }

  playError(): void {
    this.#vibrate(HAPTIC_ERROR_PATTERN);
  }

  #vibrate(pattern: number | readonly number[]): void {
    if (!this.supported() || !this.#enabled() || this.#prefersReducedMotion()) {
      return;
    }

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(typeof pattern === 'number' ? pattern : [...pattern]);
      }
    } catch {
      // Ignore vibration errors on unsupported or restricted environments
    }
  }

  #detectSupport(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  #prefersReducedMotion(): boolean {
    try {
      return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    } catch {
      return false;
    }
  }

  #loadEnabled(): boolean {
    try {
      if (typeof localStorage === 'undefined') return true;
      return localStorage.getItem(HAPTICS_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  }

  #saveEnabled(enabled: boolean): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(HAPTICS_STORAGE_KEY, String(enabled));
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }
}
