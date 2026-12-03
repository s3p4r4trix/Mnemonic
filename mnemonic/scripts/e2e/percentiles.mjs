import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearAndTrigger,
  disconnectSequenceRecorder,
  dismissBriefingIfOpen,
  installSequenceRecorder,
  pickFreePort,
  reloadAndWait,
  setViewport,
  sleep,
  waitAndReadSequence,
} from './cdp.mjs';
import { verifyInlineIcons } from './icons.mjs';
import {
  RESPONSIVE_VIEWPORTS,
  assertMinTouchTargets,
  verifyModalAcrossViewports,
} from './responsive.mjs';
import { measureContrastProbes } from './theme.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const SERVER_PATH = resolve(__dirname, 'percentile-test-server.mjs');

async function startWorkerTestServer() {
  const child = spawn(process.execPath, ['--experimental-strip-types', SERVER_PATH], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const url = await new Promise((resolveUrl, rejectUrl) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      rejectUrl(new Error(`Timed out waiting for percentile test server (stderr: ${stderr})`));
    }, 10000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      const match = /READY (http:\/\/127\.0\.0\.1:\d+)/.exec(stdout);
      if (match) {
        clearTimeout(timer);
        resolveUrl(match[1]);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    child.once('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Percentile test server exited early with code ${code}: ${stderr}`));
    });
  });

  return {
    url,
    stop: async () => {
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        await new Promise((res) => child.once('exit', res));
      }
    },
  };
}

async function playClassicLvl1ClearLvl2Fail(cdp, label) {
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click();`);
  await dismissBriefingIfOpen(cdp, { waitForOpen: false });
  const seq1 = await waitAndReadSequence(cdp, 3, { label: `${label} Lvl 1` });

  await sleep(80);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[0]}"]')?.click()`);
  await sleep(60);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[1]}"]')?.click()`);
  await clearAndTrigger(
    cdp,
    `document.querySelector('button[data-tile-id="${seq1[2]}"]')?.click();`
  );

  const seq2 = await waitAndReadSequence(cdp, 4, { label: `${label} Lvl 2` });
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
  await sleep(350);
}

async function verifyStatsDistributionContrast(cdp, themeLabel) {
  return measureContrastProbes(cdp, [
    {
      key: 'distTitle',
      selector: 'app-percentile-distribution .chart-title',
      bgSelector: 'app-percentile-distribution .chart-figure',
      minRatio: 4.5,
      label: `${themeLabel} distribution title`,
    },
    {
      key: 'distCaption',
      selector: 'app-percentile-distribution .chart-caption',
      bgSelector: 'app-percentile-distribution .chart-figure',
      minRatio: 4.5,
      label: `${themeLabel} distribution caption`,
    },
    {
      key: 'distOtherBars',
      selector: 'app-percentile-distribution .dist-bars',
      bgSelector: 'app-percentile-distribution .chart-figure',
      colorProp: 'fill',
      minRatio: 3.0,
      label: `${themeLabel} distribution bars`,
    },
    {
      key: 'distHighlightBar',
      selector: 'app-percentile-distribution .dist-bar-highlight',
      bgSelector: 'app-percentile-distribution .chart-figure',
      colorProp: 'fill',
      minRatio: 3.0,
      label: `${themeLabel} highlighted user bar`,
    },
    {
      key: 'toggleTitle',
      selector: '#percentile-opt-in-toggle .percentile-toggle-title',
      bgSelector: '#percentile-opt-in-toggle',
      minRatio: 4.5,
      label: `${themeLabel} share toggle title`,
    },
    {
      key: 'toggleBorder',
      selector: '#percentile-opt-in-toggle',
      bgSelector: '.mat-mdc-dialog-surface',
      colorProp: 'borderTopColor',
      minRatio: 3.0,
      label: `${themeLabel} share toggle border`,
    },
  ]);
}

export async function verifyPercentiles(cdp, screenshotsDir) {
  const server = await startWorkerTestServer();

  try {
    // 1. Verify Worker HTTP boundary checks directly (forged score, impossible time, bad CORS)
    const forgedRes = await fetch(`${server.url}/v1/runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://s3p4r4trix.github.io',
      },
      body: JSON.stringify({
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 999,
        level: 2,
        speedPreset: 'speed',
        usedDecoys: false,
        elapsedMs: 10000,
      }),
    });
    assert.equal(forgedRes.status, 400);
    assert.equal((await forgedRes.json()).code, 'SCORE_EXCEEDS_MAX');

    const tooFastRes = await fetch(`${server.url}/v1/runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://s3p4r4trix.github.io',
      },
      body: JSON.stringify({
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 6,
        level: 2,
        speedPreset: 'speed',
        usedDecoys: false,
        elapsedMs: 120,
      }),
    });
    assert.equal(tooFastRes.status, 400);
    assert.equal((await tooFastRes.json()).code, 'ELAPSED_TOO_SHORT');

    const badOriginRes = await fetch(
      `${server.url}/v1/percentiles?runKind=ranked&mode=classic&dateKeyOrAll=all`,
      { headers: { Origin: 'https://evil.example' } }
    );
    assert.equal(badOriginRes.status, 403);

    // 2. Point built app on localhost to local Worker server, configure Classic + Speed, play real run
    await cdp.eval(`(() => {
      localStorage.removeItem('mnemonic:stats:v6');
      localStorage.removeItem('mnemonic:percentiles-enabled');
      localStorage.setItem('mnemonic:e2e:percentile-api-url', ${JSON.stringify(server.url)});
    })()`);
    await reloadAndWait(cdp, '#start-primary-button');

    await cdp.eval(`(() => {
      if (document.documentElement.classList.contains('dark')) {
        document.querySelector('#theme-toggle-button')?.click();
      }
      const decoysBtn = document.querySelector('#decoys-toggle-button');
      if (decoysBtn?.getAttribute('aria-checked') === 'true') decoysBtn.click();
      const practiceBtn = document.querySelector('#practice-toggle-button');
      if (practiceBtn?.getAttribute('aria-checked') === 'true') practiceBtn.click();
      document.querySelector('.mode-selector .mode-pill:first-child')?.click();
      document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.click();
    })()`);
    await sleep(120);

    await playClassicLvl1ClearLvl2Fail(cdp, 'Percentiles Live');

    // Wait for fire-and-forget POST /v1/runs to populate #game-over-global-percentile
    let rankText = '';
    for (let i = 0; i < 20; i++) {
      rankText = await cdp.eval(
        `document.querySelector('#game-over-global-percentile')?.textContent?.trim() || ''`
      );
      if (rankText) break;
      await sleep(100);
    }
    assert.match(
      rankText,
      /^Global rank: Top \d+% \(\d+(?:st|nd|rd|th) percentile · 13 runs\)$/
    );

    await setViewport(cdp, 1440, 900, false);
    await sleep(100);
    const desktopScroll1440 = await cdp.eval(`(() => {
      const el = document.querySelector('app-game-over-dialog .mat-mdc-dialog-content');
      return el ? { sh: el.scrollHeight, ch: el.clientHeight, fits: el.scrollHeight <= el.clientHeight + 1 } : null;
    })()`);
    assert.equal(desktopScroll1440?.fits, true, `GameOverDialog gained a scrollbar at 1440x900: ${JSON.stringify(desktopScroll1440)}`);

    const gameOverViewports = await verifyModalAcrossViewports(
      cdp,
      'app-game-over-dialog',
      screenshotsDir,
      '40_percentiles_gameover'
    );

    await cdp.eval(
      `[...document.querySelectorAll('app-game-over-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
    );
    await sleep(250);

    // 3. Open StatsDialog and verify distribution SVG, contrast, 4 viewports, and opt-out switch
    await cdp.eval(`document.querySelector('#stats-button')?.click()`);
    await sleep(300);

    let distSvgInfo = null;
    for (let i = 0; i < 20; i++) {
      distSvgInfo = await cdp.eval(`(() => {
        const svg = document.querySelector('app-percentile-distribution svg.chart-svg');
        if (!svg) return null;
        const paths = [...svg.querySelectorAll('path')];
        return {
          ariaHidden: svg.getAttribute('aria-hidden'),
          pathCount: paths.length,
          emptyPaths: paths.filter((p) => !(p.getAttribute('d') || '').trim()).length,
          hasHighlight: Boolean(svg.querySelector('.dist-bar-highlight')),
          caption: document.querySelector('app-percentile-distribution .chart-caption')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
        };
      })()`);
      if (distSvgInfo) break;
      await sleep(100);
    }
    assert.ok(distSvgInfo, 'StatsDialog should render app-percentile-distribution SVG');
    assert.equal(distSvgInfo.ariaHidden, 'true');
    assert.ok(distSvgInfo.pathCount >= 2);
    assert.equal(distSvgInfo.emptyPaths, 0);
    assert.equal(distSvgInfo.hasHighlight, true);
    assert.match(distSvgInfo.caption, /Your score \(6 pts\): Top \d+% \(\d+(?:st|nd|rd|th) percentile · 13 runs\)/);

    await verifyInlineIcons(cdp, 'stats-percentiles-light', {
      scope: 'app-stats-dialog',
      minCount: 2,
      requiredSelectors: ['app-percentile-distribution svg.chart-svg'],
      iconFreeSelectors: ['.stats-mode-tab', '.metric-card', '#percentile-opt-in-toggle'],
    });
    const lightContrast = await verifyStatsDistributionContrast(cdp, 'light');
    const lightStatsViewports = await verifyModalAcrossViewports(
      cdp,
      'app-stats-dialog',
      screenshotsDir,
      '41_percentiles_stats_light'
    );
    await assertMinTouchTargets(cdp, 'percentiles-toggle-light', ['#percentile-opt-in-toggle']);

    // Dark theme contrast & screenshot
    await cdp.eval(
      `[...document.querySelectorAll('app-stats-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
    );
    await sleep(200);
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
    await cdp.eval(`document.querySelector('#stats-button')?.click()`);
    await sleep(250);

    const darkContrast = await verifyStatsDistributionContrast(cdp, 'dark');
    const darkStatsViewports = await verifyModalAcrossViewports(
      cdp,
      'app-stats-dialog',
      screenshotsDir,
      '42_percentiles_stats_dark'
    );

    // 4. Toggle opt-out OFF -> hides distribution, persists, and sends zero POSTs on next run
    await cdp.eval(`document.querySelector('#percentile-opt-in-toggle')?.click()`);
    await sleep(120);
    const optedOutState = await cdp.eval(`({
      checked: document.querySelector('#percentile-opt-in-toggle')?.getAttribute('aria-checked'),
      hasDist: Boolean(document.querySelector('app-percentile-distribution')),
      stored: localStorage.getItem('mnemonic:percentiles-enabled'),
    })`);
    assert.deepEqual(optedOutState, { checked: 'false', hasDist: false, stored: 'false' });

    await cdp.eval(
      `[...document.querySelectorAll('app-stats-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
    );
    await sleep(200);

    const reqCountBeforeOptOutRun = cdp.networkRequests.length;
    await playClassicLvl1ClearLvl2Fail(cdp, 'Percentiles Opted Out');
    const optedOutPosts = cdp.networkRequests
      .slice(reqCountBeforeOptOutRun)
      .filter((u) => u.includes('/v1/runs'));
    assert.equal(optedOutPosts.length, 0, 'Opting out must send zero /v1/runs requests');
    assert.equal(
      await cdp.eval(`Boolean(document.querySelector('#game-over-global-percentile'))`),
      false
    );
    await cdp.eval(
      `[...document.querySelectorAll('app-game-over-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
    );
    await sleep(200);

    // 5. Re-enable and point to closed local port -> verify silent degradation & intact local stats
    const closedPort = await pickFreePort();
    await cdp.eval(`(() => {
      localStorage.setItem('mnemonic:percentiles-enabled', 'true');
      localStorage.setItem('mnemonic:e2e:percentile-api-url', 'http://127.0.0.1:${closedPort}');
    })()`);
    await reloadAndWait(cdp, '#start-primary-button');
    await cdp.eval(`document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.click()`);
    await sleep(100);
    await playClassicLvl1ClearLvl2Fail(cdp, 'Percentiles Offline');

    const offlineState = await cdp.eval(`({
      hasRank: Boolean(document.querySelector('#game-over-global-percentile')),
      gamesPlayed: JSON.parse(localStorage.getItem('mnemonic:stats:v6') || '{}')?.byMode?.classic?.gamesPlayed ?? 0,
    })`);
    assert.equal(offlineState.hasRank, false, 'Unreachable API must hide percentile silently');
    assert.equal(offlineState.gamesPlayed, 3, 'Local stats must remain intact when API is unreachable');

    // Clean up localStorage overrides
    await cdp.eval(
      `[...document.querySelectorAll('app-game-over-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
    );
    await sleep(200);
    await cdp.eval(`(() => {
      localStorage.removeItem('mnemonic:e2e:percentile-api-url');
      localStorage.removeItem('mnemonic:percentiles-enabled');
      localStorage.removeItem('mnemonic:stats:v6');
      localStorage.removeItem('mnemonic:speed-preset');
    })()`);

    return {
      workerBoundaryChecks: true,
      rankText,
      distCaption: distSvgInfo.caption,
      lightContrast,
      darkContrast,
      gameOverViewports,
      lightStatsViewports,
      darkStatsViewports,
      optOutVerified: true,
      offlineSilentDegradation: true,
    };
  } finally {
    await server.stop();
  }
}
