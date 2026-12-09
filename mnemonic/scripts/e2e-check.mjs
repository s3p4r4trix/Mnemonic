#!/usr/bin/env node
/**
 * Reusable live-browser E2E verification script for Mnemonic Trainer.
 *
 * Uses Node 22 built-in fetch/WebSocket + Chrome DevTools Protocol (zero extra dependencies).
 *
 * Usage:
 *   node scripts/e2e-check.mjs                                  # Serves ../docs, runs all groups across 3 workers
 *   node scripts/e2e-check.mjs --url http://127.0.0.1:4200
 *   node scripts/e2e-check.mjs --screenshots-dir ./tmp-shots
 *   node scripts/e2e-check.mjs --groups core-daily,pwa --workers 2
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyLaunchMetadataAndPreview, verifyReviewTilePatterns } from './e2e/a11y-metadata.mjs';
import { verifyAnalyticsAndHaptics } from './e2e/analytics-haptics.mjs';
import { verifyModeBriefingsAndGuide } from './e2e/briefings.mjs';
import { verifyChallengeLinks } from './e2e/challenge.mjs';
import {
  clearAndTrigger,
  disconnectSequenceRecorder,
  dismissBriefingIfOpen,
  installSequenceRecorder,
  parseArgs,
  reloadAndWait,
  sleep,
  startStaticServer,
  waitAndReadSequence,
  waitForHttp,
  withIsolatedChrome,
} from './e2e/cdp.mjs';
import { verifyDailyChallengeAndReducedMotion } from './e2e/daily.mjs';
import { verifyDecoys } from './e2e/decoys.mjs';
import { verifyDualFeature } from './e2e/dual-feature.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './e2e/icons.mjs';
import { verifyPercentiles } from './e2e/percentiles.mjs';
import { verifyPracticeSandbox } from './e2e/practice.mjs';
import { verifyPwaSubpathOfflineAndUpdates } from './e2e/pwa.mjs';
import { verifyReplayLifeline } from './e2e/replay.mjs';
import { verifySpanTest } from './e2e/span-test.mjs';
import {
  verifyModalAcrossViewports,
  verifyResponsiveGameOverReview,
  verifyResponsiveGameplay,
  verifyResponsiveIdle,
} from './e2e/responsive.mjs';
import {
  contrastRatio,
  measureSettledLitTile,
  verifyIdleThemeContrast,
} from './e2e/theme.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const DOCS_DIR = resolve(__dirname, '../../docs');
const DEFAULT_WORKERS = 3;

async function runCoreAndDailyChecks(cdp, { targetUrl, screenshotsDir }) {
  // 1. Verify initial light-mode idle screen & contrast
  const title = await cdp.eval(`document.querySelector('h1')?.textContent?.trim()`);
  const hudIdle = await cdp.eval(`document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim()`);
  assert.equal(title, 'Mnemonic');
  assert.match(hudIdle, /LEVEL 1.*SCORE 0.*TILES 0 \/ 3/i);
  const lightIdleContrast = await verifyIdleThemeContrast(cdp, 'light');
  const launchMetadata = await verifyLaunchMetadataAndPreview(cdp, {
    targetUrl,
    docsDir: DOCS_DIR,
  });
  await cdp.screenshot(screenshotsDir, '1_idle_light.png');
  const responsiveIdleChecks = await verifyResponsiveIdle(cdp, screenshotsDir, 'light');

  // 2. Toggle theme to dark mode, verify contrast after 0.3s transition, & verify mute toggle persistence
  const initialDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(400);
  const toggledDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  assert.notEqual(toggledDark, initialDark, 'Theme toggle should flip dark mode class on <html>');
  const darkThemeIcon = await cdp.eval(
    `document.querySelector('#theme-toggle-button app-icon')?.getAttribute('data-icon')`
  );
  assert.equal(darkThemeIcon, 'sun', 'Dark mode header toggle should render sun icon');
  const darkIdleContrast = await verifyIdleThemeContrast(cdp, 'dark');
  const responsiveDarkIdleChecks = await verifyResponsiveIdle(cdp, screenshotsDir, 'dark');

  const initialMuted = await cdp.eval(`document.querySelector('#mute-toggle-button')?.getAttribute('aria-pressed')`);
  assert.equal(initialMuted, 'false', 'Mute toggle should default to unmuted');
  await cdp.eval(`document.querySelector('#mute-toggle-button')?.click()`);
  await sleep(100);
  const mutedAfterClick = await cdp.eval(`({
    pressed: document.querySelector('#mute-toggle-button')?.getAttribute('aria-pressed'),
    stored: localStorage.getItem('mnemonic:muted'),
    icon: document.querySelector('#mute-toggle-button app-icon')?.getAttribute('data-icon'),
  })`);
  assert.deepEqual(mutedAfterClick, { pressed: 'true', stored: 'true', icon: 'volume-off' });
  // Unmute again so audio code paths execute during gameplay
  await cdp.eval(`document.querySelector('#mute-toggle-button')?.click()`);
  await sleep(100);

  // 2b. Select Speed preset and verify ms hint
  await cdp.eval(`document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.click()`);
  await sleep(100);
  const speedSelected = await cdp.eval(`({
    presetChecked: document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.getAttribute('aria-checked'),
    hint: document.querySelector('[aria-label="Speed preset"] button:nth-child(3) .speed-pill-hint')?.textContent?.trim(),
  })`);
  assert.deepEqual(speedSelected, { presetChecked: 'true', hint: '450 ms · x1.25' });

  // 3. Start game (confirm first-time Classic briefing) and record the flashed sequence via MutationObserver
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click();`);
  await dismissBriefingIfOpen(cdp, { waitForOpen: true });

  const darkLitProbe = await measureSettledLitTile(cdp, 250);
  assert.notEqual(darkLitProbe.gridBg, 'rgba(0, 0, 0, 0)', 'Grid tray must have an explicit background');
  const darkLitCr = contrastRatio(darkLitProbe.litBg, darkLitProbe.idleBg);
  assert.ok(darkLitCr >= 3.0, `Dark lit tile contrast was ${darkLitCr}:1 (< 3.0:1)`);

  const seq1 = await waitAndReadSequence(cdp, 3, { label: 'Level 1' });

  // 4. Verify 2D arrow-key focus navigation
  const arrowFocus = await cdp.eval(`(() => {
    const t0 = document.querySelector('button[data-tile-id="0"]');
    t0.focus();
    t0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const afterRight = document.activeElement?.dataset?.tileId;
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const afterDown = document.activeElement?.dataset?.tileId;
    return { afterRight, afterDown };
  })()`);
  assert.deepEqual(arrowFocus, { afterRight: '1', afterDown: '4' });

  // 5. Complete Level 1 in exact order and verify Round Cleared! banner + Streak badge
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[0]}"]')?.click()`);
  await sleep(250);
  const darkSelProbe = await cdp.eval(`(() => {
    const sel = document.querySelector('button[data-tile-id="${seq1[0]}"]');
    const idle = document.querySelector('button.tile:not(.selected-by-player):not(.lit)');
    return {
      selectedBg: getComputedStyle(sel).backgroundColor,
      idleBg: getComputedStyle(idle).backgroundColor,
    };
  })()`);
  const darkSelectedCr = contrastRatio(darkSelProbe.selectedBg, darkSelProbe.idleBg);
  assert.ok(darkSelectedCr >= 3.0, `Dark selected tile contrast was ${darkSelectedCr}:1 (< 3.0:1)`);
  assert.notEqual(darkSelProbe.selectedBg, darkLitProbe.litBg, 'Dark selected tile must be distinct from lit tile');
  const hudMidInput = await cdp.eval(`document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim()`);
  assert.match(hudMidInput, /TILES 1 \/ 3/i);
  await cdp.screenshot(screenshotsDir, '2_input_dark.png');
  const responsivePlayChecks = await verifyResponsiveGameplay(cdp, screenshotsDir);

  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[1]}"]')?.click()`);
  // Clear sequence buffer before finishing Level 1 so Level 2's first flash is never missed if checks take >800ms
  await clearAndTrigger(cdp, `document.querySelector('button[data-tile-id="${seq1[2]}"]')?.click();`);
  await sleep(150);
  const clearedBanner = await cdp.eval(`document.querySelector('.round-cleared-banner')?.textContent?.trim()`);
  const streakBadge = await cdp.eval(`document.querySelector('.streak-badge')?.textContent?.replace(/\\s+/g, ' ').trim()`);
  assert.equal(clearedBanner, 'Round Cleared!');
  assert.equal(streakBadge, 'Streak 1');
  await verifyInlineIcons(cdp, 'round-cleared', {
    minCount: 4,
    requiredSelectors: ['.streak-badge app-icon[data-icon="flame"] svg'],
    iconFreeSelectors: ['.app-title', '.stats', 'button.tile'],
  });
  await cdp.screenshot(screenshotsDir, '3_round_cleared.png');

  // 6. Wait for Level 2 input phase and trigger Game Over to verify board review overlays + stats persistence
  const seq2 = await waitAndReadSequence(cdp, 4, { label: 'Level 2' });
  await disconnectSequenceRecorder(cdp);

  const hudLevel2 = await cdp.eval(`document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim()`);
  assert.match(hudLevel2, /LEVEL 2.*SCORE 8.*BEST 0.*TILES 0 \/ 4/i);

  const wrongTiles = await cdp.eval(`
    [...document.querySelectorAll('button[data-tile-id]')]
      .map(b => Number(b.dataset.tileId))
      .filter(id => !${JSON.stringify(seq2)}.includes(id))
      .slice(0, 2)
  `);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[1]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${wrongTiles[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${wrongTiles[1]}"]')?.click()`);
  await sleep(250);

  const gameOverState = await cdp.eval(`({
    visible: Boolean(document.querySelector('app-game-over-dialog')),
    newBestText: document.querySelector('app-game-over-dialog .new-best-pill')?.textContent?.trim() || '',
  })`);
  assert.equal(gameOverState.visible, true, 'GameOverDialogComponent should open on failure');
  assert.equal(gameOverState.newBestText, 'New Personal Best!');
  await verifyInlineIcons(cdp, 'regular-gameover-dialog', {
    scope: 'app-game-over-dialog',
    minCount: 3,
    requiredSelectors: [
      '.new-best-pill app-icon[data-icon="trophy"] svg',
      '.retry-button app-icon[data-icon="retry"] svg',
      'app-icon[data-icon="play"] svg',
    ],
    iconFreeSelectors: ['.unranked-note'],
  });
  const gameOverDialogChecks = await verifyModalAcrossViewports(
    cdp,
    'app-game-over-dialog',
    screenshotsDir,
    'gameover_dialog'
  );

  await cdp.eval(
    `[...document.querySelectorAll('app-game-over-dialog button')].find(b => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(250);
  await cdp.screenshot(screenshotsDir, '4_gameover_review.png');
  const gameOverReviewChecks = await verifyResponsiveGameOverReview(cdp, screenshotsDir);
  const tilePatterns = await verifyReviewTilePatterns(cdp, screenshotsDir);

  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await sleep(80);
  const overReducedMotion = await cdp.eval(`(() => {
    const rootStyle = getComputedStyle(document.documentElement);
    const sels = ['body', '#theme-toggle-button', '#haptics-toggle-button', '.mode-pill', '.practice-toggle', '.decoys-toggle', '.switch-track', '.switch-thumb', '.tile'];
    const out = {};
    for (const s of sels) {
      const el = document.querySelector(s);
      out[s] = el ? getComputedStyle(el).transitionDuration : null;
    }
    const wrongTile = document.querySelector('button.tile.incorrect-clicked');
    const modeSel = document.querySelector('.mode-selector');
    const speedSel = document.querySelector('.speed-selector');
    return {
      durations: out,
      tokens: {
        quick: rootStyle.getPropertyValue('--motion-dur-quick').trim(),
        fast: rootStyle.getPropertyValue('--motion-dur-fast').trim(),
        emphasis: rootStyle.getPropertyValue('--motion-dur-emphasis').trim(),
      },
      wrongTileAnimation: wrongTile ? getComputedStyle(wrongTile).animationName : null,
      modeIndicatorTransition: modeSel ? getComputedStyle(modeSel, '::before').transitionDuration : null,
      speedIndicatorTransition: speedSel ? getComputedStyle(speedSel, '::before').transitionDuration : null,
    };
  })()`);
  for (const [sel, dur] of Object.entries(overReducedMotion.durations)) {
    if (sel === '#haptics-toggle-button' && dur === null) continue;
    assert.equal(dur, '0s', `Expected 0s transitionDuration on ${sel} under reduced motion, got ${dur}`);
  }
  assert.deepEqual(overReducedMotion.tokens, { quick: '0ms', fast: '0ms', emphasis: '0ms' });
  assert.equal(overReducedMotion.wrongTileAnimation, 'none');
  assert.equal(overReducedMotion.modeIndicatorTransition, '0s');
  assert.equal(overReducedMotion.speedIndicatorTransition, '0s');
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });

  const hudAfterGameOver = await cdp.eval(`document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim()`);
  assert.match(hudAfterGameOver, /BEST 8/i);

  const review = await cdp.eval(`({
    hits: document.querySelectorAll('button.tile.correct-clicked').length,
    missed: document.querySelectorAll('button.tile.correct-not-clicked').length,
    wrong: document.querySelectorAll('button.tile.incorrect-clicked').length,
    orders: [...document.querySelectorAll('.tile-order')].map(el => el.textContent.trim()).sort(),
  })`);
  assert.deepEqual(review, { hits: 2, missed: 2, wrong: 2, orders: ['1', '2', '3', '4'] });

  // 7. Reload page to verify localStorage persistence, then open Stats dialog and test two-step Reset Stats
  const reloadRequestStart = cdp.networkRequests.length;
  await reloadAndWait(cdp, '#stats-button');
  const reloadIconCheck = await verifyInlineIcons(cdp, 'after-reload', {
    minCount: 6,
    iconFreeSelectors: ['.app-title', '.stats', '.mode-pill'],
  });
  assert.equal(
    cdp.networkRequests.slice(reloadRequestStart).some((u) => /Material\+Icons|fonts\.googleapis\.com\/icon/i.test(u)),
    false,
    'Reload must not request external Material Icons font'
  );
  const hudAfterReload = await cdp.eval(`document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim()`);
  assert.match(hudAfterReload, /BEST 8/i, 'Personal best should persist across page reload');

  const speedAfterReload = await cdp.eval(`({
    presetChecked: document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.getAttribute('aria-checked'),
  })`);
  assert.deepEqual(speedAfterReload, { presetChecked: 'true' }, 'Speed preset should persist across page reload');

  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);
  const statsDialogText = await cdp.eval(
    `document.querySelector('app-stats-dialog')?.innerText?.replace(/\\s+/g, ' ').trim() || ''`
  );
  assert.match(statsDialogText, /BEST SCORE 8/i);
  assert.match(statsDialogText, /MAX SPAN 3/i);
  assert.match(statsDialogText, /ORDER ACCURACY 100%/i);
  await verifyInlineIcons(cdp, 'stats-dialog-classic', {
    scope: 'app-stats-dialog',
    minCount: 1,
    requiredSelectors: ['#reset-stats-button app-icon[data-icon="trash"] svg'],
    iconFreeSelectors: ['.stats-mode-tab', '.metric-card'],
  });
  await assertButtonsNoWrapOrOverflow(
    cdp,
    'stats-dialog-classic',
    'app-stats-dialog button:not(.heatmap-cell)'
  );
  await cdp.screenshot(screenshotsDir, '5_stats_dialog.png');

  await cdp.eval(`document.querySelector('#reset-stats-button')?.click()`);
  await sleep(150);
  await cdp.eval(`document.querySelector('#confirm-reset-stats')?.click()`);
  await sleep(150);
  const statsAfterReset = await cdp.eval(`({
    stored: localStorage.getItem('mnemonic:stats:v1'),
    v5Stored: localStorage.getItem('mnemonic:stats:v5'),
    v6ClassicGames: JSON.parse(localStorage.getItem('mnemonic:stats:v6') || '{}')?.byMode?.classic?.gamesPlayed ?? 0,
    dialogText: document.querySelector('app-stats-dialog')?.innerText?.replace(/\\s+/g, ' ').trim() || '',
  })`);
  assert.equal(statsAfterReset.stored, null);
  assert.equal(statsAfterReset.v5Stored, null);
  assert.equal(statsAfterReset.v6ClassicGames, 0);
  assert.match(statsAfterReset.dialogText, /No ranked runs recorded yet/i);

  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find(b => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(250);

  const daily = await verifyDailyChallengeAndReducedMotion(cdp, screenshotsDir);

  return {
    title,
    themeToggle: true,
    muteToggle: true,
    arrowFocus,
    clearedBanner,
    streakBadge,
    hudLevel2,
    hudAfterGameOver,
    hudAfterReload,
    newBestText: gameOverState.newBestText,
    statsDialogReset: true,
    dailyDeterministic: true,
    dailyHeatmapCells: daily.dailyHeatmapCells,
    heatmapTapInspect: true,
    reducedMotion: { ...overReducedMotion, ...daily.reducedMotionDurations },
    contrastChecks: {
      lightIdle: lightIdleContrast,
      darkIdle: darkIdleContrast,
      darkLitVsIdle: darkLitCr,
      darkSelectedVsIdle: darkSelectedCr,
      lightLitVsIdle: daily.lightLitCr,
      lightSelectedVsIdle: daily.lightSelectedCr,
    },
    responsiveChecks: {
      idle: responsiveIdleChecks,
      darkIdle: responsiveDarkIdleChecks,
      gameplay: responsivePlayChecks,
      gameOverReview: gameOverReviewChecks,
      gameOverDialog: gameOverDialogChecks,
      dailyGameOverDialog: daily.dailyGameOverModalChecks,
      dailyStatsDialog: daily.dailyStatsModalChecks,
    },
    launchMetadata,
    tilePatterns,
    inlineIconCountAfterReload: reloadIconCheck,
    review,
  };
}

function runWithBrowser(targetUrl, groupName, fn) {
  return withIsolatedChrome(
    targetUrl,
    async (cdp) => {
      const result = await fn(cdp);
      assert.deepEqual(
        cdp.consoleErrors,
        [],
        `[${groupName}] Unexpected console errors: ${cdp.consoleErrors.join('; ')}`
      );
      return result;
    },
    { profilePrefix: `mnemonic-e2e-${groupName}-` }
  );
}

const GROUP_RUNNERS = {
  'core-daily': ({ targetUrl, screenshotsDir }) =>
    runWithBrowser(targetUrl, 'core-daily', (cdp) =>
      runCoreAndDailyChecks(cdp, { targetUrl, screenshotsDir })
    ),
  'briefings-span': ({ targetUrl, screenshotsDir }) =>
    runWithBrowser(targetUrl, 'briefings-span', async (cdp) => {
      const briefings = await verifyModeBriefingsAndGuide(cdp, screenshotsDir);
      const spanTest = await verifySpanTest(cdp, screenshotsDir);
      return { briefings, spanTest };
    }),
  'practice-replay': ({ targetUrl, screenshotsDir }) =>
    runWithBrowser(targetUrl, 'practice-replay', async (cdp) => {
      const practice = await verifyPracticeSandbox(cdp, screenshotsDir);
      const replay = await verifyReplayLifeline(cdp, screenshotsDir);
      const challenge = await verifyChallengeLinks(cdp, targetUrl, screenshotsDir);
      return { practice, replay, challenge };
    }),
  decoys: ({ targetUrl, screenshotsDir }) =>
    runWithBrowser(targetUrl, 'decoys', (cdp) => verifyDecoys(cdp, screenshotsDir)),
  'dual-feature': ({ targetUrl, screenshotsDir }) =>
    runWithBrowser(targetUrl, 'dual-feature', (cdp) => verifyDualFeature(cdp, screenshotsDir)),
  'analytics-haptics': ({ targetUrl, screenshotsDir }) =>
    runWithBrowser(targetUrl, 'analytics-haptics', (cdp) =>
      verifyAnalyticsAndHaptics(cdp, screenshotsDir)
    ),
  percentiles: ({ targetUrl, screenshotsDir }) =>
    runWithBrowser(targetUrl, 'percentiles', (cdp) =>
      verifyPercentiles(cdp, screenshotsDir)
    ),
  pwa: async ({ providedUrl, screenshotsDir }) => {
    if (!providedUrl) {
      assert.equal(existsSync(resolve(DOCS_DIR, 'ngsw.json')), true, 'Built docs/ missing ngsw.json');
    }
    return existsSync(resolve(DOCS_DIR, 'ngsw.json'))
      ? verifyPwaSubpathOfflineAndUpdates(DOCS_DIR, screenshotsDir)
      : null;
  },
};

async function runGroupPool(groupNames, workers, ctx) {
  const results = {};
  let nextIndex = 0;
  let firstError = null;

  async function worker() {
    while (nextIndex < groupNames.length && !firstError) {
      const idx = nextIndex++;
      const name = groupNames[idx];
      const startedAt = Date.now();
      try {
        const output = await GROUP_RUNNERS[name](ctx);
        results[name] = { durationMs: Date.now() - startedAt, output };
      } catch (err) {
        firstError ??= err;
        nextIndex = groupNames.length;
      }
    }
  }

  const workerCount = Math.max(1, Math.min(workers, groupNames.length));
  await Promise.allSettled(Array.from({ length: workerCount }, () => worker()));
  if (firstError) throw firstError;
  return results;
}

async function main() {
  const startedAt = Date.now();
  const { url: providedUrl, screenshotsDir, groups, workers } = parseArgs(process.argv.slice(2));
  const selectedGroups = groups ?? Object.keys(GROUP_RUNNERS);
  for (const name of selectedGroups) {
    if (!Object.hasOwn(GROUP_RUNNERS, name)) {
      throw new Error(
        `Unknown E2E group "${name}". Valid groups: ${Object.keys(GROUP_RUNNERS).join(', ')}`
      );
    }
  }

  let staticServer = null;
  let targetUrl = providedUrl;
  const needsMainServer = selectedGroups.some((g) => g !== 'pwa');

  try {
    if (!targetUrl && needsMainServer) {
      const started = await startStaticServer(DOCS_DIR);
      staticServer = started.server;
      targetUrl = started.url;
    }
    if (targetUrl && needsMainServer) {
      await waitForHttp(targetUrl);
    }

    const workerCount = workers ?? DEFAULT_WORKERS;
    const groupResults = await runGroupPool(selectedGroups, workerCount, {
      targetUrl,
      providedUrl,
      screenshotsDir,
    });

    const timingsMs = Object.fromEntries(
      selectedGroups.map((name) => [name, groupResults[name].durationMs])
    );

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          targetUrl,
          workers: Math.min(workerCount, selectedGroups.length),
          totalDurationMs: Date.now() - startedAt,
          timingsMs,
          groups: Object.fromEntries(
            selectedGroups.map((name) => [name, groupResults[name].output])
          ),
          consoleErrors: 0,
        },
        null,
        2
      )
    );
  } finally {
    if (staticServer) {
      staticServer.closeAllConnections?.();
      await new Promise((resolveClose) => staticServer.close(resolveClose));
    }
  }
}

main().catch((err) => {
  console.error('E2E check failed:', err);
  process.exit(1);
});
