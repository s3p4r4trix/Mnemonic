import {ChangeDetectionStrategy, Component, computed, inject, OnInit, signal} from '@angular/core';
import {DOCUMENT} from '@angular/common';
import {MatButton, MatIconButton} from '@angular/material/button';
import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {GameComponent} from './components/game/game';
import {IconComponent} from './components/icon/icon';
import {
  ModeBriefingDialogComponent,
  ModeBriefingDialogData,
} from './components/mode-briefing-dialog/mode-briefing-dialog';
import {StatsDialogComponent} from './components/stats-dialog/stats-dialog';
import {GuideTopicId} from './models/mode-briefing.model';
import {GameService} from './services/game.service';
import {HapticsService} from './services/haptics.service';
import {PwaInstallService} from './services/pwa-install.service';
import {PwaUpdateService} from './services/pwa-update.service';
import {SoundService} from './services/sound.service';

const THEME_COLORS = {
  light: '#f8f7fc',
  dark: '#11101a',
} as const;

type AppBanner =
  | {
      readonly kind: 'update';
      readonly id: 'pwa-update-banner';
      readonly message: string;
      readonly actionId: 'pwa-update-apply-button';
      readonly actionIcon: 'retry';
      readonly actionLabel: 'Reload';
      readonly dismissId: 'pwa-update-dismiss-button';
    }
  | {
      readonly kind: 'install';
      readonly id: 'pwa-install-banner';
      readonly message: string;
      readonly actionId: 'pwa-install-action-button';
      readonly actionIcon: 'download';
      readonly actionLabel: 'Install' | 'How to install';
      readonly dismissId: 'pwa-install-dismiss-button';
    };

@Component({
  selector: 'app-root',
  imports: [GameComponent, IconComponent, MatButton, MatDialogModule, MatIconButton],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './app.scss'
})
export class App implements OnInit {
  protected title = 'mnemonic';
  private document: Document = inject(DOCUMENT);
  readonly gameService = inject(GameService);
  readonly hapticsService = inject(HapticsService);
  readonly pwaInstall = inject(PwaInstallService);
  readonly pwaUpdate = inject(PwaUpdateService);
  readonly soundService = inject(SoundService);
  readonly #dialog = inject(MatDialog);
  currentTheme = signal<'light' | 'dark'>('light');

  readonly showUpdateBanner = computed(() => {
    const state = this.gameService.gameState();
    return this.pwaUpdate.hasPendingUpdate() && (state === 'idle' || state === 'over');
  });

  readonly updateBannerMessage = computed(() =>
    this.pwaUpdate.updateKind() === 'unrecoverable'
      ? 'Cached app files need a reload.'
      : 'A new version is ready.'
  );

  readonly activeBanner = computed<AppBanner | null>(() => {
    const state = this.gameService.gameState();
    if (state !== 'idle' && state !== 'over') {
      return null;
    }
    if (this.showUpdateBanner()) {
      return {
        kind: 'update',
        id: 'pwa-update-banner',
        message: this.updateBannerMessage(),
        actionId: 'pwa-update-apply-button',
        actionIcon: 'retry',
        actionLabel: 'Reload',
        dismissId: 'pwa-update-dismiss-button',
      };
    }
    const installAction = this.pwaInstall.installAction();
    if (
      installAction !== 'none' &&
      !this.gameService.practiceEnabled() &&
      !(state === 'idle' && this.gameService.activeChallenge() !== null)
    ) {
      return {
        kind: 'install',
        id: 'pwa-install-banner',
        message: 'Play offline from your home screen.',
        actionId: 'pwa-install-action-button',
        actionIcon: 'download',
        actionLabel: installAction === 'prompt' ? 'Install' : 'How to install',
        dismissId: 'pwa-install-dismiss-button',
      };
    }
    return null;
  });

  ngOnInit(): void {
    if (typeof window !== 'undefined') {
      this.gameService.applyChallengeFromSearch(window.location.search);
    }
    const storedTheme = this.#readStoredTheme();
    if (storedTheme === 'light' || storedTheme === 'dark') {
      this.currentTheme.set(storedTheme);
    } else if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ) {
      this.currentTheme.set('dark');
    }
    this.#applyTheme();
  }

  toggleTheme(): void {
    this.currentTheme.update(current => (current === 'light' ? 'dark' : 'light'));
    this.#saveStoredTheme(this.currentTheme());
    this.#applyTheme();
  }

  toggleMute(): void {
    this.soundService.toggleMute();
  }

  toggleHaptics(): void {
    this.hapticsService.toggle();
  }

  openStats(): void {
    this.#dialog.open(StatsDialogComponent, {
      panelClass: 'app-dialog-panel',
      maxWidth: 'min(92vw, 480px)',
      maxHeight: '92dvh',
    });
  }

  openRulesGuide(): void {
    const activeTopic: GuideTopicId = this.gameService.isSpanTest()
      ? 'span-test'
      : this.gameService.isDailyChallenge()
        ? 'daily'
        : this.gameService.practiceEnabled()
          ? 'practice'
          : this.gameService.mode();
    this.#openGuide(activeTopic);
  }

  applyPwaUpdate(): void {
    void this.pwaUpdate.applyUpdate();
  }

  dismissPwaUpdate(): void {
    this.pwaUpdate.dismiss();
  }

  onBannerAction(kind: AppBanner['kind']): void {
    if (kind === 'update') {
      this.applyPwaUpdate();
      return;
    }
    if (this.pwaInstall.prompting()) {
      return;
    }
    if (this.pwaInstall.installAction() === 'prompt') {
      void this.pwaInstall.promptInstall();
      return;
    }
    this.#openGuide('install');
  }

  #openGuide(activeTopic: GuideTopicId): void {
    this.#dialog.open(ModeBriefingDialogComponent, {
      data: {
        mode: 'guide',
        activeTopic,
      } satisfies ModeBriefingDialogData,
      panelClass: 'app-dialog-panel',
      maxWidth: 'min(92vw, 440px)',
      maxHeight: '92dvh',
    });
  }

  onBannerDismiss(kind: AppBanner['kind']): void {
    if (kind === 'update') {
      this.dismissPwaUpdate();
      return;
    }
    this.pwaInstall.dismiss();
  }

  #applyTheme(): void {
    const theme = this.currentTheme();
    this.document.documentElement.classList.remove('dark', 'light');
    this.document.documentElement.classList.add(theme);
    this.document.body.classList.remove('dark', 'light');
    this.document.querySelector('meta[name="theme-color"]')?.setAttribute(
      'content',
      THEME_COLORS[theme]
    );
  }

  #readStoredTheme(): string | null {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem('theme') : null;
    } catch {
      return null;
    }
  }

  #saveStoredTheme(theme: 'light' | 'dark'): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('theme', theme);
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }

  get muteAriaLabel(): string {
    return this.soundService.muted() ? 'Unmute sound' : 'Mute sound';
  }

  get hapticsAriaLabel(): string {
    return this.hapticsService.enabled() ? 'Disable haptics' : 'Enable haptics';
  }

  get themeAriaLabel(): string {
    return this.currentTheme() === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
  }
}
