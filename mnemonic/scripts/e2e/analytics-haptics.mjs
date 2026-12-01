import assert from 'node:assert/strict';
import {
  clearAndTrigger,
  disconnectSequenceRecorder,
  dismissBriefingIfOpen,
  installSequenceRecorder,
  reloadAndWait,
  setViewport,
  sleep,
  waitAndReadSequence,
} from './cdp.mjs';
import { verifyInlineIcons } from './icons.mjs';
import { assertMinTouchTargets, verifyModalAcrossViewports } from './responsive.mjs';
import { measureContrastProbes } from './theme.mjs';

async function installVibrateStub(cdp) {
  await cdp.eval(`(() => {
    window.__vibeCalls = [];
    Object.defineProperty(navigator, 'vibrate', {
      value: (pattern) => {
        window.__vibeCalls.push(Array.isArray(pattern) ? [...pattern] : pattern);
        return true;
      },
      configurable: true,
    });
  })()`);
}

async function readVibrateCalls(cdp) {
  return cdp.eval(`(() => {
    const out = [...(window.__vibeCalls || [])];
    window.__vibeCalls = [];
    return out;
  })()`);
}

async function ensureLightThemeAndClassicSpeed(cdp) {
  await cdp.eval(`(() => {
    if (document.documentElement.classList.contains('dark')) {
      document.querySelector('#theme-toggle-button')?.click();
    }
    const decoysBtn = document.querySelector('#decoys-toggle-button');
    if (decoysBtn?.getAttribute('aria-checked') === 'true') {
      decoysBtn.click();
    }
    const practiceBtn = document.querySelector('#practice-toggle-button');
    if (practiceBtn?.getAttribute('aria-checked') === 'true') {
      practiceBtn.click();
    }
    document.querySelector('.mode-selector .mode-pill:first-child')?.click();
    document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.click();
  })()`);
  await sleep(120);
}

async function playRankedClassicClearLvl1FailLvl2(cdp, { verifyVibratePatterns = false } = {}) {
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click();`);
  await dismissBriefingIfOpen(cdp, { waitForOpen: false });
  const seq1 = await waitAndReadSequence(cdp, 3, { label: 'Analytics/Haptics Level 1' });

  if (verifyVibratePatterns) {
    assert.deepEqual(
      await readVibrateCalls(cdp),
      [],
      'Sequence playback must not trigger haptic vibration'
    );
  }

  await sleep(100);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[0]}"]')?.click()`);
  await sleep(80);
  if (verifyVibratePatterns) {
    assert.deepEqual(await readVibrateCalls(cdp), [12], 'First tile tap should vibrate 12ms');
  }

  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[1]}"]')?.click()`);
  await sleep(80);
  if (verifyVibratePatterns) {
    assert.deepEqual(await readVibrateCalls(cdp), [12], 'Second tile tap should vibrate 12ms');
  }

  await clearAndTrigger(
    cdp,
    `document.querySelector('button[data-tile-id="${seq1[2]}"]')?.click();`
  );
  await sleep(100);
  if (verifyVibratePatterns) {
    assert.deepEqual(
      await readVibrateCalls(cdp),
      [[18, 35, 24]],
      'Round clear should trigger round-cleared haptic pattern without a double tap pulse'
    );
  }

  const seq2 = await waitAndReadSequence(cdp, 4, { label: 'Analytics/Haptics Level 2' });
  await disconnectSequenceRecorder(cdp);

  const wrongTiles = await cdp.eval(`
    [...document.querySelectorAll('button[data-tile-id]')]
      .map((b) => Number(b.dataset.tileId))
      .filter((id) => !${JSON.stringify(seq2)}.includes(id))
      .slice(0, 2)
  `);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[1]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${wrongTiles[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${wrongTiles[1]}"]')?.click()`);
  await sleep(250);

  if (verifyVibratePatterns) {
    const calls = await readVibrateCalls(cdp);
    assert.deepEqual(
      calls,
      [12, 12, 12, [35, 45, 55]],
      'Level 2 misses should fire 3 tap pulses followed by one Game Over error pattern'
    );
  }

  const paceText = await cdp.eval(
    `document.querySelector('#game-over-recall-pace')?.textContent?.trim() || ''`
  );
  assert.match(paceText, /^Avg recall pace: \d+ ms\/tile$/);

  await cdp.eval(
    `[...document.querySelectorAll('app-game-over-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(250);
  return paceText;
}

async function verifyProgressChartContrast(cdp, themeLabel) {
  return measureContrastProbes(cdp, [
    {
      key: 'chartTitle',
      selector: 'app-progress-chart .chart-title',
      bgSelector: '.chart-figure',
      minRatio: 4.5,
      label: `${themeLabel} progress chart title`,
    },
    {
      key: 'chartLegend',
      selector: 'app-progress-chart .chart-legend',
      bgSelector: '.chart-figure',
      minRatio: 4.5,
      label: `${themeLabel} progress chart legend`,
    },
    {
      key: 'chartCaption',
      selector: 'app-progress-chart .chart-caption',
      bgSelector: '.chart-figure',
      minRatio: 4.5,
      label: `${themeLabel} progress chart caption`,
    },
    {
      key: 'spanAxisText',
      selector: 'app-progress-chart .chart-axis-span',
      bgSelector: '.chart-figure',
      colorProp: 'fill',
      minRatio: 4.5,
      label: `${themeLabel} span axis ticks`,
    },
    {
      key: 'paceAxisText',
      selector: 'app-progress-chart .chart-axis-pace',
      bgSelector: '.chart-figure',
      colorProp: 'fill',
      minRatio: 4.5,
      label: `${themeLabel} pace axis ticks`,
    },
    {
      key: 'spanLine',
      selector: 'app-progress-chart .chart-span-line',
      bgSelector: '.chart-figure',
      colorProp: 'stroke',
      minRatio: 3.0,
      label: `${themeLabel} span line stroke`,
    },
    {
      key: 'paceLine',
      selector: 'app-progress-chart .chart-pace-line',
      bgSelector: '.chart-figure',
      colorProp: 'stroke',
      minRatio: 3.0,
      label: `${themeLabel} pace line stroke`,
    },
  ]);
}

export async function verifyAnalyticsAndHaptics(cdp, screenshotsDir) {
  // Clean slate for haptics and v5/v6 stats before testing
  await cdp.eval(`(() => {
    localStorage.removeItem('mnemonic:haptics');
    localStorage.removeItem('mnemonic:stats:v5');
    localStorage.removeItem('mnemonic:stats:v6');
    localStorage.removeItem('mnemonic:decoys');
  })()`);
  await reloadAndWait(cdp, '#haptics-toggle-button');
  await ensureLightThemeAndClassicSpeed(cdp);

  // 1. Verify #haptics-toggle-button presence, icon, ARIA, touch targets, and persistence
  const initialHaptics = await cdp.eval(`({
    present: Boolean(document.querySelector('#haptics-toggle-button')),
    pressed: document.querySelector('#haptics-toggle-button')?.getAttribute('aria-pressed'),
    icon: document.querySelector('#haptics-toggle-button app-icon')?.getAttribute('data-icon'),
  })`);
  assert.deepEqual(initialHaptics, { present: true, pressed: 'true', icon: 'vibrate-on' });

  for (const vp of [
    { key: 'mobile320', width: 320, height: 568, mobile: true },
    { key: 'mobile390', width: 390, height: 664, mobile: true },
    { key: 'landscape667', width: 667, height: 375, mobile: true },
    { key: 'desktop1440', width: 1440, height: 900, mobile: false },
  ]) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    await assertMinTouchTargets(cdp, `haptics-header@${vp.key}`, ['#haptics-toggle-button']);
    const headerOverflow = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth`);
    assert.equal(headerOverflow, false, `Header overflow at ${vp.key} with 4 buttons`);
  }
  await setViewport(cdp, 430, 820, true);

  await installVibrateStub(cdp);
  await cdp.eval(`document.querySelector('#haptics-toggle-button')?.click()`);
  await sleep(80);
  const toggledOff = await cdp.eval(`({
    pressed: document.querySelector('#haptics-toggle-button')?.getAttribute('aria-pressed'),
    icon: document.querySelector('#haptics-toggle-button app-icon')?.getAttribute('data-icon'),
    stored: localStorage.getItem('mnemonic:haptics'),
    vibes: window.__vibeCalls,
  })`);
  assert.deepEqual(toggledOff, {
    pressed: 'false',
    icon: 'vibrate-off',
    stored: 'false',
    vibes: [],
  });

  // Reload to confirm persisted OFF state, then toggle ON and check preview tap
  await reloadAndWait(cdp, '#haptics-toggle-button');
  assert.equal(
    await cdp.eval(`document.querySelector('#haptics-toggle-button')?.getAttribute('aria-pressed')`),
    'false'
  );
  await installVibrateStub(cdp);
  await cdp.eval(`document.querySelector('#haptics-toggle-button')?.click()`);
  await sleep(80);
  const toggledOn = await cdp.eval(`({
    pressed: document.querySelector('#haptics-toggle-button')?.getAttribute('aria-pressed'),
    icon: document.querySelector('#haptics-toggle-button app-icon')?.getAttribute('data-icon'),
    stored: localStorage.getItem('mnemonic:haptics'),
  })`);
  assert.deepEqual(toggledOn, { pressed: 'true', icon: 'vibrate-on', stored: 'true' });
  assert.deepEqual(await readVibrateCalls(cdp), [12], 'Toggling haptics ON should fire 12ms preview tap');

  // Verify reduced-motion suppression and 0ms icon transition
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await sleep(80);
  const hapticsReduced = await cdp.eval(`({
    iconAnim: getComputedStyle(document.querySelector('#haptics-toggle-button app-icon')).animationName,
    quickToken: getComputedStyle(document.documentElement).getPropertyValue('--motion-dur-quick').trim(),
  })`);
  assert.deepEqual(hapticsReduced, { iconAnim: 'none', quickToken: '0ms' });
  await cdp.eval(`(() => {
    document.querySelector('#haptics-toggle-button')?.click();
    document.querySelector('#haptics-toggle-button')?.click();
  })()`);
  await sleep(80);
  assert.deepEqual(
    await readVibrateCalls(cdp),
    [],
    'prefers-reduced-motion: reduce must suppress haptics vibration'
  );
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  await sleep(80);

  // 2. Play ranked run verifying live vibration patterns + Game Over recall pace
  await ensureLightThemeAndClassicSpeed(cdp);
  await readVibrateCalls(cdp);
  const firstRunPace = await playRankedClassicClearLvl1FailLvl2(cdp, {
    verifyVibratePatterns: true,
  });

  // Verify toggling haptics OFF silences gameplay vibrations
  await cdp.eval(`document.querySelector('#haptics-toggle-button')?.click()`);
  await sleep(80);
  await readVibrateCalls(cdp);
  await playRankedClassicClearLvl1FailLvl2(cdp, { verifyVibratePatterns: false });
  assert.deepEqual(
    await readVibrateCalls(cdp),
    [],
    'Disabled haptics toggle must produce zero vibrations during gameplay'
  );
  await cdp.eval(`document.querySelector('#haptics-toggle-button')?.click()`);
  await sleep(80);
  await readVibrateCalls(cdp);

  // 3. Seed mnemonic:stats:v5 and verify auto-migration -> v6, then add 2 timed runs and audit ProgressChart
  await cdp.eval(`(() => {
    localStorage.removeItem('mnemonic:stats:v6');
    localStorage.setItem('mnemonic:stats:v5', JSON.stringify({
      version: 5,
      byMode: {
        classic: {
          version: 1,
          gamesPlayed: 2,
          bestScore: 16,
          highestLevel: 3,
          maxMemorySpan: 4,
          bestStreak: 2,
          totalInSequenceTiles: 7,
          totalOutOfSequenceTiles: 0,
          recentRuns: [
            {
              id: 'legacy-2',
              timestamp: 1700000002000,
              score: 16,
              level: 3,
              maxSpan: 4,
              bestStreak: 2,
              inSequenceTiles: 7,
              outOfSequenceTiles: 0,
              usedReplay: false,
              usedDecoys: false
            },
            {
              id: 'legacy-1',
              timestamp: 1700000001000,
              score: 6,
              level: 2,
              maxSpan: 3,
              bestStreak: 1,
              inSequenceTiles: 3,
              outOfSequenceTiles: 0,
              usedReplay: false,
              usedDecoys: false
            }
          ]
        }
      }
    }));
  })()`);
  await reloadAndWait(cdp, '#haptics-toggle-button');
  await ensureLightThemeAndClassicSpeed(cdp);

  const migratedV6 = await cdp.eval(`JSON.parse(localStorage.getItem('mnemonic:stats:v6') || '{}')`);
  assert.equal(migratedV6.version, 6, 'v5 store must auto-migrate to mnemonic:stats:v6');
  assert.equal(migratedV6.byMode?.classic?.recentRuns?.length, 2);
  assert.equal(migratedV6.byMode?.classic?.recentRuns?.[0]?.recallMsPerTile, null);
  assert.equal(migratedV6.byMode?.classic?.recentRuns?.[1]?.recallMsPerTile, null);

  // Complete 2 real timed runs so migrated + timed points render dual-axis Span & Pace chart
  await playRankedClassicClearLvl1FailLvl2(cdp);
  await playRankedClassicClearLvl1FailLvl2(cdp);

  const postTimedV6 = await cdp.eval(`JSON.parse(localStorage.getItem('mnemonic:stats:v6') || '{}')`);
  assert.equal(postTimedV6.byMode?.classic?.recentRuns?.length, 4);
  assert.ok(postTimedV6.byMode?.classic?.recentRuns?.[0]?.recallMsPerTile > 0);
  assert.ok(postTimedV6.byMode?.classic?.recentRuns?.[1]?.recallMsPerTile > 0);

  // 4. Open StatsDialog and verify dual-axis chart in light & dark themes across all 4 viewports
  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);

  const chartProbe = await cdp.eval(`(() => {
    const svg = document.querySelector('app-progress-chart svg.chart-svg');
    const paths = [...(svg?.querySelectorAll('path') || [])];
    return {
      hasChart: Boolean(svg),
      ariaHidden: svg?.getAttribute('aria-hidden'),
      hasSpanLine: Boolean(svg?.querySelector('.chart-span-line')),
      hasPaceLine: Boolean(svg?.querySelector('.chart-pace-line')),
      spanPoints: svg?.querySelectorAll('.chart-span-point').length ?? 0,
      pacePoints: svg?.querySelectorAll('.chart-pace-point').length ?? 0,
      emptyPaths: paths.filter((p) => !(p.getAttribute('d') || '').trim()).length,
      caption: document.querySelector('app-progress-chart .chart-caption')?.textContent?.trim() || '',
    };
  })()`);
  assert.equal(chartProbe.hasChart, true);
  assert.equal(chartProbe.ariaHidden, 'true');
  assert.equal(chartProbe.hasSpanLine, true);
  assert.equal(chartProbe.hasPaceLine, true);
  assert.equal(chartProbe.spanPoints, 4);
  assert.equal(chartProbe.pacePoints, 2);
  assert.equal(chartProbe.emptyPaths, 0);
  assert.match(chartProbe.caption, /^5-run median span: .+ · recall pace: \d+ ms\/tile$/);

  await verifyInlineIcons(cdp, 'stats-analytics-light', {
    scope: 'app-stats-dialog',
    minCount: 2,
    requiredSelectors: ['app-progress-chart svg.chart-svg'],
    iconFreeSelectors: ['.stats-mode-tab', '.metric-card'],
  });
  const lightChartContrast = await verifyProgressChartContrast(cdp, 'light');
  const lightChartViewports = await verifyModalAcrossViewports(
    cdp,
    'app-stats-dialog',
    screenshotsDir,
    '32_analytics_stats_light'
  );

  // Switch to dark theme and re-verify chart contrast & 4 viewports
  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(250);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  await cdp.eval(`(() => {
    localStorage.removeItem('mnemonic:stats:v5');
    localStorage.removeItem('mnemonic:stats:v6');
    localStorage.removeItem('mnemonic:haptics');
    localStorage.removeItem('mnemonic:speed-preset');
  })()`);
  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);

  const darkChartContrast = await verifyProgressChartContrast(cdp, 'dark');
  const darkChartViewports = await verifyModalAcrossViewports(
    cdp,
    'app-stats-dialog',
    screenshotsDir,
    '33_analytics_stats_dark'
  );

  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(250);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  await cdp.eval(`(() => {
    localStorage.removeItem('mnemonic:stats:v5');
    localStorage.removeItem('mnemonic:stats:v6');
    localStorage.removeItem('mnemonic:haptics');
    localStorage.removeItem('mnemonic:speed-preset');
  })()`);

  return {
    firstRunPace,
    hapticsPatternsVerified: true,
    v5ToV6Migrated: true,
    chartCaption: chartProbe.caption,
    lightChartContrast,
    darkChartContrast,
    lightChartViewports,
    darkChartViewports,
  };
}
