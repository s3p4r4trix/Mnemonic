import {DOCUMENT} from '@angular/common';
import {computed, DestroyRef, inject, Injectable, InjectionToken, signal} from '@angular/core';
import {SwUpdate, VersionReadyEvent} from '@angular/service-worker';

export type PwaUpdateKind = 'none' | 'ready' | 'unrecoverable';

export const PWA_UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const PWA_ACTIVATE_TIMEOUT_MS = 2_000;

export const PWA_RELOAD_PAGE = new InjectionToken<() => void>('PWA_RELOAD_PAGE');

@Injectable({
  providedIn: 'root',
})
export class PwaUpdateService {
  readonly #swUpdate = inject(SwUpdate, {optional: true});
  readonly #document = inject(DOCUMENT);
  readonly #destroyRef = inject(DestroyRef);
  readonly #reloadOverride = inject(PWA_RELOAD_PAGE, {optional: true});

  readonly #updateKind = signal<PwaUpdateKind>('none');
  readonly #dismissed = signal(false);
  #lastCheckAt = Date.now();
  #applying = false;

  readonly updateKind = this.#updateKind.asReadonly();
  readonly dismissed = this.#dismissed.asReadonly();
  readonly hasPendingUpdate = computed(
    () => this.#updateKind() !== 'none' && !this.#dismissed()
  );

  constructor() {
    const swUpdate = this.#swUpdate;
    if (!swUpdate?.isEnabled) {
      return;
    }

    const versionSub = swUpdate.versionUpdates.subscribe((event) => {
      if (event.type === 'VERSION_READY') {
        this.#markUpdatePending('ready', event);
      }
    });

    const unrecoverableSub = swUpdate.unrecoverable.subscribe(() => {
      this.#markUpdatePending('unrecoverable');
    });

    const onVisibilityChange = () => {
      if (
        this.#document.visibilityState === 'visible' &&
        Date.now() - this.#lastCheckAt >= PWA_UPDATE_CHECK_INTERVAL_MS
      ) {
        void this.checkForUpdate();
      }
    };
    this.#document.addEventListener('visibilitychange', onVisibilityChange);

    this.#destroyRef.onDestroy(() => {
      versionSub.unsubscribe();
      unrecoverableSub.unsubscribe();
      this.#document.removeEventListener('visibilitychange', onVisibilityChange);
    });
  }

  async checkForUpdate(): Promise<boolean> {
    if (!this.#swUpdate?.isEnabled) {
      return false;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }
    this.#lastCheckAt = Date.now();
    try {
      return await this.#swUpdate.checkForUpdate();
    } catch {
      return false;
    }
  }

  async applyUpdate(): Promise<void> {
    if (this.#applying) {
      return;
    }
    this.#applying = true;
    try {
      if (this.#updateKind() === 'ready' && this.#swUpdate?.isEnabled) {
        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
          await Promise.race([
            this.#swUpdate.activateUpdate(),
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, PWA_ACTIVATE_TIMEOUT_MS);
            }),
          ]);
        } catch {
          // Reload still resets the page cleanly onto the active worker version.
        } finally {
          if (timer !== null) {
            clearTimeout(timer);
          }
        }
      }
      this.#reloadPage();
    } finally {
      this.#applying = false;
    }
  }

  dismiss(): void {
    this.#dismissed.set(true);
  }

  #markUpdatePending(kind: Exclude<PwaUpdateKind, 'none'>, _event?: VersionReadyEvent): void {
    this.#updateKind.set(kind);
    this.#dismissed.set(false);
  }

  #reloadPage(): void {
    if (this.#reloadOverride) {
      this.#reloadOverride();
      return;
    }
    this.#document.defaultView?.location.reload();
  }
}
