import assert from 'node:assert/strict';
import {
  clearAndTrigger,
  disconnectSequenceRecorder,
  dismissBriefingIfOpen,
  installSequenceRecorder,
  setViewport,
  sleep,
  waitAndReadSequence,
  waitForMessage,
} from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import {
  RESPONSIVE_VIEWPORTS,
  assertMinTouchTargets,
  verifyModalAcrossViewports,
} from './responsive.mjs';
import { measureContrastProbes } from './theme.mjs';

async function waitForCondition(cdp, expr, errorMessage, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await cdp.eval(expr)) return;
    } catch {
      // Ignore transient navigation execution context setup
    }
    await sleep(50);
  }
  assert.fail(errorMessage);
}

async function navigateAndWaitForChallenge(cdp, url) {
  await cdp.eval(`window.__challengeNavSentinel = true`);
  await cdp.send('Page.navigate', { url });
  await waitForCondition(
    cdp,
    `!window.__challengeNavSentinel && Boolean(document.querySelector('#challenge-banner'))`,
    `Timed out waiting for #challenge-banner at ${url}`,
    6000
  );
  await sleep(80);
}

async function verifyBannerContrastAndLayout(cdp, themeLabel, { withPlayDaily = false } = {}) {
  const probes = [
    {
      key: 'titleCr',
      selector: '.challenge-banner-title',
      bgSelector: '.challenge-banner',
      minRatio: 4.5,
      label: `${themeLabel} challenge banner title`,
    },
    {
      key: 'metaCr',
      selector: '.challenge-banner-meta',
      bgSelector: '.challenge-banner',
      minRatio: 4.5,
      label: `${themeLabel} challenge banner meta`,
    },
    {
      key: 'dismissCr',
      selector: '#dismiss-challenge-button',
      bgSelector: '.challenge-banner',
      minRatio: 4.5,
      label: `${themeLabel} dismiss challenge button`,
    },
  ];
  if (withPlayDaily) {
    probes.push({
      key: 'playDailyCr',
      selector: '#challenge-play-daily-button',
      minRatio: 4.5,
      label: `${themeLabel} play daily challenge button`,
    });
  }

  const contrast = await measureContrastProbes(cdp, probes);

  await verifyInlineIcons(cdp, `challenge-banner-${themeLabel}`, {
    scope: '#challenge-banner',
    minCount: 2,
    requiredSelectors: [
      '.challenge-banner-title app-icon[data-icon="trophy"] svg',
      '#dismiss-challenge-button app-icon[data-icon="x"] svg',
    ],
  });

  const touchSelectors = withPlayDaily
    ? ['#challenge-play-daily-button', '#dismiss-challenge-button']
    : ['#dismiss-challenge-button'];

  const viewports = {};
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    await sleep(60);
    const probe = await cdp.eval(`(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
    }))()`);
    assert.ok(
      probe.scrollW <= probe.innerW,
      `challenge-banner@${themeLabel}@${vp.key}: horizontal overflow ${probe.scrollW} > ${probe.innerW}`
    );
    if (vp.key === 'mobile320') {
      assert.ok(
        probe.scrollH <= probe.innerH,
        `challenge-banner@${themeLabel}@mobile320: vertical overflow ${probe.scrollH} > ${probe.innerH}`
      );
    }
    await assertMinTouchTargets(cdp, `challenge-banner-${themeLabel}@${vp.key}`, touchSelectors);
    await assertButtonsNoWrapOrOverflow(
      cdp,
      `challenge-banner-${themeLabel}@${vp.key}`,
      '#challenge-banner button'
    );
    viewports[vp.key] = { scrollH: probe.scrollH, innerH: probe.innerH };
  }
  await setViewport(cdp, 430, 820, true);
  return { contrast, viewports };
}

export async function verifyChallengeLinks(cdp, targetUrl, screenshotsDir) {
  const baseUrl = new URL('./', targetUrl);
  const rankedChallengeUrl = new URL(baseUrl.toString());
  // Legacy link shared with Decoys on ('1' flag) must still open as a plain ranked challenge
  rankedChallengeUrl.searchParams.set('c', 'r.reverse.speed.1.5.2.3');

  // 1. Open ranked challenge link and verify pre-selected settings + banner contrast/layout
  await navigateAndWaitForChallenge(cdp, rankedChallengeUrl.toString());
  const rankedState = await cdp.eval(`(() => ({
    title: document.querySelector('#challenge-banner .challenge-banner-title')?.textContent?.trim() || '',
    meta: document.querySelector('#challenge-banner .challenge-banner-meta')?.textContent?.trim() || '',
    reverseChecked: document.querySelector('[aria-label="Game mode"] button:nth-child(2)')?.getAttribute('aria-checked'),
    speedChecked: document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.getAttribute('aria-checked'),
    hasDecoysToggle: Boolean(document.querySelector('#decoys-toggle-button')),
    practiceChecked: document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked'),
  }))()`);
  assert.equal(rankedState.title, 'Challenge: Beat 5 pts');
  assert.equal(rankedState.meta, 'Reverse Recall · Speed · Lvl 2 · Span 3');
  assert.equal(rankedState.reverseChecked, 'true');
  assert.equal(rankedState.speedChecked, 'true');
  assert.equal(rankedState.hasDecoysToggle, false);
  assert.equal(rankedState.practiceChecked, 'false');

  // Light and dark banner contrast + responsive checks
  const isDarkInitially = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  if (isDarkInitially) {
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
  }
  const lightBanner = await verifyBannerContrastAndLayout(cdp, 'light');
  await cdp.screenshot(screenshotsDir, 'challenge_banner_light.png');

  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  const darkBanner = await verifyBannerContrastAndLayout(cdp, 'dark');
  await cdp.screenshot(screenshotsDir, 'challenge_banner_dark.png');

  // Reduced motion zeros .challenge-banner animation
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await sleep(80);
  const bannerAnimation = await cdp.eval(
    `getComputedStyle(document.querySelector('#challenge-banner')).animationName`
  );
  assert.equal(bannerAnimation, 'none', 'Expected .challenge-banner animation to disable under reduced motion');
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });

  // 2. Play challenged run, beat target score (11 > 5: 9 pts * 1.25 speed), and copy counter-challenge link
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click();`);
  await dismissBriefingIfOpen(cdp);

  const activeBadge = await cdp.eval(`document.querySelector('.challenge-badge')?.textContent?.trim() || ''`);
  assert.equal(activeBadge, 'Target 5');
  await verifyInlineIcons(cdp, 'challenge-active-run', {
    minCount: 3,
    iconFreeSelectors: ['.challenge-badge'],
  });

  const seq1 = await waitAndReadSequence(cdp, 3, { label: 'Challenge Reverse Lvl 1' });
  for (const id of [...seq1].reverse()) {
    await cdp.eval(`document.querySelector('button[data-tile-id="${id}"]')?.click()`);
    await sleep(30);
  }
  await waitForMessage(cdp, 'Round Cleared!');

  const seq2 = await waitAndReadSequence(cdp, 4, { label: 'Challenge Reverse Lvl 2' });
  await disconnectSequenceRecorder(cdp);
  const wrong2 = await cdp.eval(`
    [...document.querySelectorAll('button[data-tile-id]')]
      .map(b => Number(b.dataset.tileId))
      .find(id => !${JSON.stringify(seq2)}.includes(id))
  `);
  for (const id of [...seq2].reverse().slice(0, 3)) {
    await cdp.eval(`document.querySelector('button[data-tile-id="${id}"]')?.click()`);
    await sleep(30);
  }
  await cdp.eval(`document.querySelector('button[data-tile-id="${wrong2}"]')?.click()`);
  await waitForCondition(
    cdp,
    `(() => {
      const pill = document.querySelector('app-game-over-dialog #challenge-outcome-pill');
      const surface = pill?.closest('.mat-mdc-dialog-surface');
      if (!pill || !surface) return false;
      const cs = getComputedStyle(surface);
      return cs.opacity === '1' && cs.transform === 'none';
    })()`,
    'Timed out waiting for Game Over dialog challenge outcome pill'
  );

  const gameOverChallenge = await cdp.eval(`({
    pillText: document.querySelector('#challenge-outcome-pill')?.textContent?.trim() || '',
    isBeat: document.querySelector('#challenge-outcome-pill')?.classList.contains('is-beat') || false,
    copyBtnText: document.querySelector('#copy-ranked-result-button')?.textContent?.trim() || '',
    hasCopyIcon: Boolean(document.querySelector('#copy-ranked-result-button app-icon[data-icon="copy"] svg')),
  })`);
  assert.equal(gameOverChallenge.pillText, 'Challenge Beaten! (+6 vs 5 pts)');
  assert.equal(gameOverChallenge.isBeat, true);
  assert.equal(gameOverChallenge.copyBtnText, 'Copy Result');
  assert.equal(gameOverChallenge.hasCopyIcon, true);

  const pageOrigin = await cdp.eval(`location.origin`);
  await cdp.send('Browser.grantPermissions', {
    origin: pageOrigin,
    permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
  });
  await cdp.eval(`document.querySelector('#copy-ranked-result-button')?.click()`, { userGesture: true });
  let copiedText = '';
  for (let i = 0; i < 20; i++) {
    const label = await cdp.eval(
      `document.querySelector('#copy-ranked-result-button')?.textContent?.trim() || ''`
    );
    if (label === 'Copied!') {
      copiedText = await cdp.eval(`navigator.clipboard.readText()`);
      break;
    }
    await sleep(75);
  }
  assert.match(copiedText, /^Mnemonic Reverse Recall · Speed$/m);
  assert.match(copiedText, /Score: 11 · Lvl 2 · Span 3/);
  assert.match(copiedText, /Can you beat it\? .*\?c=r\.reverse\.speed\.0\.11\.2\.3/);

  const gameOverModalChecks = await verifyModalAcrossViewports(
    cdp,
    'app-game-over-dialog',
    screenshotsDir,
    'challenge_gameover_dialog'
  );

  // Close dialog, switch mode, and verify banner + ?c= URL clear
  await cdp.eval(
    `[...document.querySelectorAll('app-game-over-dialog button')].find(b => b.textContent.trim() === 'Close')?.click()`
  );
  await waitForCondition(
    cdp,
    `!document.querySelector('app-game-over-dialog')`,
    'Timed out waiting for Game Over dialog to close'
  );
  await cdp.eval(`document.querySelector('[aria-label="Game mode"] button:nth-child(1)')?.click()`);
  await waitForCondition(
    cdp,
    `!document.querySelector('#challenge-banner') && !location.search.includes('c=')`,
    'Timed out waiting for challenge banner and ?c= param to clear on mode switch'
  );

  // 3. Open Daily Challenge link for today, verify Play Daily layout/contrast and dismiss cleanup
  const todayKey = await cdp.eval(`(() => {
    const d = new Date();
    const y = String(d.getFullYear()).padStart(4, '0');
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  })()`);
  const dailyChallengeUrl = new URL(baseUrl.toString());
  dailyChallengeUrl.searchParams.set('c', `d.${todayKey}.99.3.4`);

  await navigateAndWaitForChallenge(cdp, dailyChallengeUrl.toString());
  const dailyBannerState = await cdp.eval(`({
    title: document.querySelector('#challenge-banner .challenge-banner-title')?.textContent?.trim() || '',
    hasPlayDaily: Boolean(document.querySelector('#challenge-play-daily-button')),
  })`);
  assert.equal(dailyBannerState.title, 'Daily Challenge: Beat 99 pts');
  assert.equal(dailyBannerState.hasPlayDaily, true);

  const dailyBannerLayout = await verifyBannerContrastAndLayout(cdp, 'daily', {
    withPlayDaily: true,
  });
  await cdp.screenshot(screenshotsDir, 'daily_challenge_banner.png');

  await cdp.eval(`document.querySelector('#dismiss-challenge-button')?.click()`);
  await waitForCondition(
    cdp,
    `!document.querySelector('#challenge-banner') && !location.search.includes('c=')`,
    'Timed out waiting for daily challenge banner and ?c= param to clear on dismiss'
  );

  return {
    lightBanner,
    darkBanner,
    dailyBannerLayout,
    gameOverChallenge,
    gameOverModalChecks,
    dailyBannerVerified: true,
  };
}
