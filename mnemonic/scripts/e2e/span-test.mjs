import assert from 'node:assert/strict';
import { verifySpanOverGuideFocus } from './briefings.mjs';
import {
  clearAndTrigger,
  disconnectSequenceRecorder,
  installSequenceRecorder,
  reloadAndWait,
  setViewport,
  sleep,
  waitAndReadSequence,
  waitForMessage,
} from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import {
  RESPONSIVE_VIEWPORTS,
  assertDialogSurfaceAtCurrentViewport,
  assertMinTouchTargets,
} from './responsive.mjs';
import { measureContrastProbes } from './theme.mjs';

async function verifySpanTriggerContrast(cdp, expectedMode) {
  return measureContrastProbes(cdp, [
    {
      key: 'textCr',
      selector: '#span-test-button',
      minRatio: 4.5,
      label: `${expectedMode} #span-test-button text`,
    },
    {
      key: 'borderCr',
      selector: '#span-test-button',
      bgSelector: 'body',
      colorProp: 'borderTopColor',
      minRatio: 3.0,
      label: `${expectedMode} #span-test-button border`,
    },
  ]);
}

async function verifySpanDialogContrast(cdp, theme) {
  return measureContrastProbes(cdp, [
    {
      key: 'heroCr',
      selector: 'app-span-test-dialog .hero-value',
      minRatio: 4.5,
      label: `${theme} SpanTestDialog hero`,
    },
    {
      key: 'disclaimerCr',
      selector: 'app-span-test-dialog .educational-disclaimer',
      minRatio: 4.5,
      label: `${theme} SpanTestDialog disclaimer`,
    },
    {
      key: 'selectTextCr',
      selector: '#span-age-bracket',
      minRatio: 4.5,
      label: `${theme} SpanTestDialog select text`,
    },
    {
      key: 'selectBorderCr',
      selector: '#span-age-bracket',
      bgSelector: '.chart-figure',
      colorProp: 'borderTopColor',
      minRatio: 3.0,
      label: `${theme} SpanTestDialog select border`,
    },
  ]);
}

async function verifySpanDialogViewports(cdp, screenshotsDir, theme) {
  const results = {};
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const { surface } = await assertDialogSurfaceAtCurrentViewport(
      cdp,
      'app-span-test-dialog',
      `SpanTestDialog ${theme}@${vp.key}`,
      { checkActionOverflow: false }
    );
    const selectH = await cdp.eval(
      `Number((document.querySelector('#span-age-bracket')?.getBoundingClientRect()?.height || 0).toFixed(1))`
    );
    assert.ok(selectH >= 43.9, `SpanTestDialog ${theme}@${vp.key} #span-age-bracket height ${selectH} < 44px`);

    await assertMinTouchTargets(cdp, `span-dialog-${theme}@${vp.key}`, [
      'app-span-test-dialog button',
      '#span-age-bracket',
    ]);
    await verifyInlineIcons(cdp, `span-dialog-${theme}@${vp.key}`, {
      scope: 'app-span-test-dialog',
      minCount: 3,
      requiredSelectors: [
        '#retest-span-button app-icon[data-icon="retry"] svg',
        'figure svg.chart-svg',
      ],
      iconFreeSelectors: ['.summary-card', '.chart-caption'],
    });
    await assertButtonsNoWrapOrOverflow(
      cdp,
      `span-dialog-${theme}@${vp.key}`,
      'app-span-test-dialog button'
    );

    await cdp.screenshot(screenshotsDir, `span_dialog_${theme}_${vp.key}.png`);
    results[vp.key] = {
      surfaceWidth: Math.round(surface.right - surface.left),
      surfaceHeight: Math.round(surface.bottom - surface.top),
    };
  }
  await setViewport(cdp, 430, 820, true);
  return results;
}

export async function verifySpanTest(cdp, screenshotsDir) {
  // Reload cleanly into light idle state while preserving existing stats/daily/briefing localStorage
  await reloadAndWait(cdp, '#span-test-button');

  const isDarkInit = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  if (isDarkInit) {
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
  }

  const storageSnapshot = await cdp.eval(`({
    statsV5: localStorage.getItem('mnemonic:stats:v5'),
    dailyV1: localStorage.getItem('mnemonic:daily:v1'),
  })`);

  // 1. Verify #span-test-button contrast, icon, and 44px touch targets across all 4 viewports (with Practice closed and open)
  const lightTriggerContrast = await verifySpanTriggerContrast(cdp, 'light');
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  const darkTriggerContrast = await verifySpanTriggerContrast(cdp, 'dark');
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);

  for (const practiceOpen of [false, true]) {
    if (practiceOpen) {
      await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
      await sleep(100);
    }
    for (const vp of RESPONSIVE_VIEWPORTS) {
      await setViewport(cdp, vp.width, vp.height, vp.mobile);
      const m = await cdp.eval(`({
        sw: document.documentElement.scrollWidth,
        sh: document.documentElement.scrollHeight,
        iw: window.innerWidth,
        ih: window.innerHeight,
      })`);
      const label = `span-idle-${practiceOpen ? 'practice-open' : 'practice-closed'}@${vp.key}`;
      assert.ok(m.sw <= m.iw && m.sh <= m.ih, `${label} overflow: ${m.sw}x${m.sh} > ${m.iw}x${m.ih}`);
      await assertMinTouchTargets(cdp, label, [
        '#practice-toggle-button',
        '#decoys-toggle-button',
        '#span-test-button',
        '#rules-guide-button',
      ]);
      await verifyInlineIcons(cdp, label, {
        minCount: 8,
        requiredSelectors: [
          '#decoys-toggle-button app-icon[data-icon="zap"] svg',
          '#span-test-button app-icon[data-icon="activity"] svg',
          '#rules-guide-button app-icon[data-icon="help"] svg',
        ],
        iconFreeSelectors: ['.app-title', '.stats', '.mode-pill'],
      });
      await assertButtonsNoWrapOrOverflow(
        cdp,
        label,
        '#practice-toggle-button, #decoys-toggle-button, #span-test-button, #rules-guide-button'
      );
      if (!practiceOpen && vp.key === 'mobile320') {
        await cdp.screenshot(screenshotsDir, '16_span_idle_320.png');
      }
    }
    if (practiceOpen) {
      await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
      await sleep(100);
    }
  }
  await setViewport(cdp, 430, 820, true);

  // 2. Launch Span Test (briefing already dismissed) and run 10 rounds with SpanRoundDialog pauses
  const plan = [true, false, false, false, true, true, false, true, true, true];
  const expectedSpans = [4, 5, 4, 3, 2, 2, 3, 2, 2, 3];
  await installSequenceRecorder(cdp, { trackMaxSimultaneous: true });
  await clearAndTrigger(cdp, `document.querySelector('#span-test-button')?.click();`);
  await sleep(120);
  assert.equal(
    await cdp.eval(`Boolean(document.querySelector('app-mode-briefing-dialog'))`),
    false,
    'Dismissed Span Test briefing must not re-open on second launch'
  );

  for (let i = 0; i < plan.length; i++) {
    const seq = await waitAndReadSequence(cdp, expectedSpans[i], { label: `Span Round ${i + 1}` });

    if (plan[i]) {
      for (const id of seq) {
        await cdp.eval(`document.querySelector('button[data-tile-id="${id}"]')?.click()`);
      }
      if (i < plan.length - 1) {
        const msg = await waitForMessage(cdp, 'Cleared!');
        if (i === 0) assert.match(msg, /Next: Span 5/i);
        if (i === 4) assert.match(msg, /1 more pass to step up/i);
      }
    } else {
      const wrong = await cdp.eval(`
        [...document.querySelectorAll('button[data-tile-id]')]
          .map(b => Number(b.dataset.tileId))
          .find(id => !${JSON.stringify(seq)}.includes(id))
      `);
      if (i === 2) {
        await cdp.send('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
        });
      }
      await cdp.eval(`document.querySelector('button[data-tile-id="${wrong}"]')?.click()`);
      const msg = await waitForMessage(cdp, 'Missed');
      if (i === 1) {
        assert.match(msg, /Span 5 Missed.*Next: Span 4/i);
        const missedReview = await cdp.eval(`({
          wrong: document.querySelectorAll('button.tile.incorrect-clicked').length,
          missed: document.querySelectorAll('button.tile.correct-not-clicked').length,
        })`);
        assert.equal(missedReview.wrong, 1);
        assert.equal(missedReview.missed, 5);
        await cdp.screenshot(screenshotsDir, '18_span_missed_review.png');
      } else if (i === 2) {
        const reducedMiss = await cdp.eval(`({
          bannerAnim: getComputedStyle(document.querySelector('.span-missed-banner')).animationName,
          tileAnim: getComputedStyle(document.querySelector('button.tile.incorrect-clicked')).animationName,
        })`);
        assert.equal(reducedMiss.bannerAnim, 'none');
        assert.equal(reducedMiss.tileAnim, 'none');
        await cdp.send('Emulation.setEmulatedMedia', { features: [] });
      }
    }

    if (i < plan.length - 1) {
      for (let w = 0; w < 20; w++) {
        if (await cdp.eval(`Boolean(document.querySelector('#span-next-round-button'))`)) break;
        await sleep(80);
      }
      await sleep(220);

      if (i === 0) {
        const passRoundModal = await cdp.eval(
          `document.querySelector('app-span-round-dialog')?.innerText?.replace(/\\s+/g, ' ').trim() || ''`
        );
        assert.match(passRoundModal, /Round 1 of 10.*Span 4 Cleared!.*Next: Round 2 · Span 5/i);
        await cdp.screenshot(screenshotsDir, 'span_round_passed_dialog.png');
      } else if (i === 1) {
        // Confirm missed round stays paused until player clicks Start Round 3 (no auto-advance)
        await sleep(1200);
        assert.equal(
          await cdp.eval(`Boolean(document.querySelector('app-span-round-dialog'))`),
          true,
          'Missed Span Test round must stay paused on SpanRoundDialog until player advances'
        );
        for (const theme of ['light', 'dark']) {
          if (theme === 'dark') {
            await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
            await sleep(350);
          }
          for (const vp of RESPONSIVE_VIEWPORTS) {
            await setViewport(cdp, vp.width, vp.height, vp.mobile);
            await assertDialogSurfaceAtCurrentViewport(
              cdp,
              'app-span-round-dialog',
              `SpanRoundDialog ${theme}@${vp.key}`,
              { requireScrollCheck: false, checkActionOverflow: false }
            );
            await assertMinTouchTargets(cdp, `span-round-${theme}@${vp.key}`, [
              'app-span-round-dialog button',
            ]);
            await verifyInlineIcons(cdp, `span-round-${theme}@${vp.key}`, {
              scope: 'app-span-round-dialog',
              minCount: 1,
              requiredSelectors: ['#span-next-round-button app-icon[data-icon="play"] svg'],
              iconFreeSelectors: ['.round-status-banner', '.next-round-card'],
            });
            await assertButtonsNoWrapOrOverflow(
              cdp,
              `span-round-${theme}@${vp.key}`,
              'app-span-round-dialog button'
            );
            if (theme === 'light' && vp.key === 'mobile320') {
              await cdp.screenshot(screenshotsDir, 'span_round_missed_light_320.png');
            }
            if (theme === 'dark' && vp.key === 'desktop1440') {
              await cdp.screenshot(screenshotsDir, 'span_round_missed_dark_1440.png');
            }
          }
        }
        await setViewport(cdp, 430, 820, true);
        await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
        await sleep(350);
      }

      await clearAndTrigger(cdp, `document.querySelector('#span-next-round-button')?.click();`);
      await sleep(220);
    }
  }

  // Wait for Round 10 completion dialog
  for (let i = 0; i < 30; i++) {
    if (await cdp.eval(`Boolean(document.querySelector('app-span-test-dialog'))`)) break;
    await sleep(100);
  }
  await sleep(250);

  const maxSimultaneousLit = await disconnectSequenceRecorder(cdp);
  assert.equal(
    maxSimultaneousLit,
    1,
    `Strict sequential playback must never light > 1 tile simultaneously (saw ${maxSimultaneousLit})`
  );

  const dialogSummary = await cdp.eval(`({
    title: document.querySelector('app-span-test-dialog .span-test-title')?.textContent?.trim() || '',
    hero: document.querySelector('app-span-test-dialog .hero-value')?.textContent?.trim() || '',
    hasBestPill: Boolean(document.querySelector('app-span-test-dialog .new-best-pill')),
    text: document.querySelector('app-span-test-dialog')?.innerText?.replace(/\\s+/g, ' ').trim() || '',
  })`);
  assert.equal(dialogSummary.title, 'Span Test Complete');
  assert.equal(dialogSummary.hero, '3.0');
  assert.equal(dialogSummary.hasBestPill, true);
  assert.match(dialogSummary.text, /Not a clinical or medical score/i);

  // 3. Verify dialog across all 4 viewports in both light and dark themes + age bracket selection
  const lightDialogContrast = await verifySpanDialogContrast(cdp, 'light');
  const lightDialogViewports = await verifySpanDialogViewports(cdp, screenshotsDir, 'light');

  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  const darkDialogContrast = await verifySpanDialogContrast(cdp, 'dark');
  const darkDialogViewports = await verifySpanDialogViewports(cdp, screenshotsDir, 'dark');

  await cdp.eval(`(() => {
    const sel = document.querySelector('#span-age-bracket');
    sel.value = '30-39';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(120);
  const afterBracket = await cdp.eval(`({
    summary: document.querySelector('app-span-test-dialog .comparison-summary')?.textContent?.trim() || '',
    hasDot: Boolean(document.querySelector('app-span-test-dialog circle.corsi-selected-dot')),
  })`);
  assert.match(afterBracket.summary, /Below the 30–39 yrs reference band/i);
  assert.equal(afterBracket.hasDot, true);

  await cdp.eval(
    `[...document.querySelectorAll('app-span-test-dialog button')].find(b => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(200);

  // Retry Level must stay hidden after Span Test completion, and #rules-guide-button opens directly on Span Test tab
  const overButtons = await cdp.eval(
    `[...document.querySelectorAll('app-setup-panel button')].map(b => b.textContent.trim())`
  );
  assert.ok(!overButtons.includes('Retry Level'), 'Retry Level must remain hidden on Span Test over');
  await verifySpanOverGuideFocus(cdp);

  // 4. Reload page and verify persisted span + age bracket, then open Stats -> Span tab & Reset
  await reloadAndWait(cdp, '#stats-button');

  const persisted = await cdp.eval(`({
    spanRaw: localStorage.getItem('mnemonic:span-test'),
    statsV5: localStorage.getItem('mnemonic:stats:v5'),
    dailyV1: localStorage.getItem('mnemonic:daily:v1'),
  })`);
  assert.ok(persisted.spanRaw, 'Span Test result must persist in localStorage');
  assert.equal(persisted.statsV5, storageSnapshot.statsV5, 'Span Test must not alter StatsService storage');
  assert.equal(persisted.dailyV1, storageSnapshot.dailyV1, 'Span Test must not alter DailyChallengeService storage');
  const parsedSpan = JSON.parse(persisted.spanRaw);
  assert.equal(parsedSpan.bestSpan, 3);
  assert.equal(parsedSpan.ageBracket, '30-39');

  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);
  await cdp.eval(`document.querySelector('#stats-tab-span')?.click()`);
  await sleep(250);
  const statsSpanText = await cdp.eval(
    `document.querySelector('app-stats-dialog')?.innerText?.replace(/\\s+/g, ' ').trim() || ''`
  );
  assert.match(statsSpanText, /BEST SPAN 3\.0/i);
  assert.match(statsSpanText, /30–39 yrs reference band/i);
  assert.match(statsSpanText, /6\/10/);
  await verifyInlineIcons(cdp, 'stats-dialog-span', {
    scope: 'app-stats-dialog',
    minCount: 1,
    iconFreeSelectors: ['.stats-mode-tab', '.metric-card'],
  });
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    await assertDialogSurfaceAtCurrentViewport(cdp, 'app-stats-dialog', `Stats > Span @${vp.key}`, {
      requireScrollCheck: false,
      checkActionOverflow: false,
    });
    await assertMinTouchTargets(cdp, `stats-span@${vp.key}`, ['app-stats-dialog button:not(.heatmap-cell)']);
    await assertButtonsNoWrapOrOverflow(cdp, `stats-span@${vp.key}`, 'app-stats-dialog button:not(.heatmap-cell)');
  }
  await setViewport(cdp, 430, 820, true);
  await cdp.screenshot(screenshotsDir, '21_stats_span_tab.png');

  await cdp.eval(`document.querySelector('#reset-stats-button')?.click()`);
  await sleep(120);
  await cdp.eval(`document.querySelector('#confirm-reset-stats')?.click()`);
  await sleep(120);
  const afterReset = await cdp.eval(`({
    spanRaw: localStorage.getItem('mnemonic:span-test'),
    dialogText: document.querySelector('app-stats-dialog')?.innerText?.replace(/\\s+/g, ' ').trim() || '',
  })`);
  assert.equal(afterReset.spanRaw, null);
  assert.match(afterReset.dialogText, /No span tests completed yet/i);

  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find(b => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(200);

  // 5. Reduced motion verification on Span Test trigger
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await sleep(80);
  const reducedTriggerDur = await cdp.eval(
    `getComputedStyle(document.querySelector('#span-test-button')).transitionDuration`
  );
  assert.equal(reducedTriggerDur, '0s');
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });

  return {
    lightTriggerContrast,
    darkTriggerContrast,
    maxSimultaneousLit,
    lightDialogContrast,
    darkDialogContrast,
    lightDialogViewports,
    darkDialogViewports,
  };
}
