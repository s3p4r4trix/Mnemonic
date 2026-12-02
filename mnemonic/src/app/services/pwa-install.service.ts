import {DOCUMENT} from '@angular/common';
import {computed, DestroyRef, inject, Injectable, signal} from '@angular/core';

export type PwaInstallAction = 'none' | 'prompt' | 'manual';

export const PWA_INSTALL_DISMISSED_KEY = 'mnemonic:install-dismissed';

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

interface NavigatorWithInstallHints extends Navigator {
  readonly standalone?: boolean;
  readonly userAgentData?: {readonly mobile?: boolean};
}

@Injectable({
  providedIn: 'root',
})
export class PwaInstallService {
  readonly #document = inject(DOCUMENT);
  readonly #destroyRef = inject(DestroyRef);

  readonly #deferredPrompt = signal<BeforeInstallPromptEvent | null>(null);
  readonly #dismissed = signal<boolean>(this.#readDismissed());
  readonly #installed = signal<boolean>(this.#detectInstalled());
  readonly #manualSupported = signal<boolean>(this.#detectMobileBrowser());
  readonly #prompting = signal<boolean>(false);

  readonly dismissed = this.#dismissed.asReadonly();
  readonly installed = this.#installed.asReadonly();
  readonly prompting = this.#prompting.asReadonly();

  readonly installAction = computed<PwaInstallAction>(() => {
    if (this.#installed() || this.#dismissed()) {
      return 'none';
    }
    if (this.#deferredPrompt() !== null) {
      return 'prompt';
    }
    if (this.#manualSupported()) {
      return 'manual';
    }
    return 'none';
  });

  constructor() {
    const win = this.#document.defaultView;
    if (!win) {
      return;
    }

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      this.#deferredPrompt.set(event as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      this.#deferredPrompt.set(null);
      this.#installed.set(true);
    };

    win.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    win.addEventListener('appinstalled', onAppInstalled);

    const displayMedia = win.matchMedia?.('(display-mode: standalone)');
    const onDisplayModeChange = () => {
      this.#installed.set(this.#detectInstalled());
    };
    displayMedia?.addEventListener?.('change', onDisplayModeChange);

    this.#destroyRef.onDestroy(() => {
      win.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      win.removeEventListener('appinstalled', onAppInstalled);
      displayMedia?.removeEventListener?.('change', onDisplayModeChange);
    });
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (this.#prompting()) {
      return 'unavailable';
    }
    const promptEvent = this.#deferredPrompt();
    if (!promptEvent) {
      return 'unavailable';
    }

    this.#prompting.set(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        this.#installed.set(true);
      } else {
        this.dismiss();
      }
      return choice.outcome;
    } catch {
      return 'unavailable';
    } finally {
      this.#deferredPrompt.set(null);
      this.#prompting.set(false);
    }
  }

  dismiss(): void {
    this.#dismissed.set(true);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PWA_INSTALL_DISMISSED_KEY, '1');
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }

  #readDismissed(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(PWA_INSTALL_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  }

  #detectInstalled(): boolean {
    const win = this.#document.defaultView;
    const nav = win?.navigator as NavigatorWithInstallHints | undefined;
    if (nav?.standalone === true) {
      return true;
    }
    return win?.matchMedia?.('(display-mode: standalone)')?.matches ?? false;
  }

  #detectMobileBrowser(): boolean {
    const win = this.#document.defaultView;
    const nav = win?.navigator as NavigatorWithInstallHints | undefined;
    if (!nav) {
      return false;
    }
    if (nav.userAgentData?.mobile === true) {
      return true;
    }
    const ua = nav.userAgent || '';
    if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
      return true;
    }
    // iPadOS 13+ Safari reports MacIntel with multi-touch capability.
    return nav.platform === 'MacIntel' && nav.maxTouchPoints > 1;
  }
}
