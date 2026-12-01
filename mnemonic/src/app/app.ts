import {ChangeDetectionStrategy, Component, computed, inject, OnInit, signal} from '@angular/core';
import {DOCUMENT} from '@angular/common';
import {MatButton, MatIconButton} from '@angular/material/button';
import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {GameComponent} from './components/game/game';
import {IconComponent} from './components/icon/icon';
import {StatsDialogComponent} from './components/stats-dialog/stats-dialog';
import {GameService} from './services/game.service';
import {HapticsService} from './services/haptics.service';
import {PwaUpdateService} from './services/pwa-update.service';
import {SoundService} from './services/sound.service';

const THEME_COLORS = {
  light: '#f8f7fc',
  dark: '#11101a',
} as const;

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

  ngOnInit(): void {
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

  applyPwaUpdate(): void {
    void this.pwaUpdate.applyUpdate();
  }

  dismissPwaUpdate(): void {
    this.pwaUpdate.dismiss();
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
