import assert from 'node:assert/strict';
import { reloadAndWait, setViewport, sleep, waitForMessage } from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import {
  RESPONSIVE_VIEWPORTS,
  assertDialogSurfaceAtCurrentViewport,
  assertMinTouchTargets,
} from './responsive.mjs';
import { measureContrastProbes } from './theme.mjs';

async function verifySpanActiveAbortLayout(cdp, screenshotsDir) {
  const results = {};
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const m = await cdp.eval(`(() => {
      const hud = document.querySelector('.hud-panel')?.getBoundingClientRect();
      const board = document.querySelector('.board-stage')?.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        hudRight: hud?.right || 0,
        boardLeft: board?.left || 0,
      };
    })()`);
    assert.ok(m.scrollWidth <= m.innerWidth, `span-active@${vp.key} horizontal overflow: ${m.scrollWidth} > ${m.innerWidth}`);
    assert.ok(m.scrollHeight <= m.innerHeight, `span-active@${vp.key} vertical overflow: ${m.scrollHeight} > ${m.innerHeight}`);
    if (vp.key === 'landscape667') {
      assert.ok(m.boardLeft >= m.hudRight - 2, `667x375 span-active not two-column: boardLeft=${m.boardLeft} hudRight=${m.hudRight}`);
    }
    await assertMinTouchTargets(cdp, `span-active@${vp.key}`, ['header button', '#end-span-test-button']);
    await verifyInlineIcons(cdp, `span-active@${vp.key}`, {
      minCount: 3,
      iconFreeSelectors: ['.app-title', '.stats', '.span-test-badge', '#end-span-test-button'],
    });
    if (vp.key === 'mobile320' || vp.key === 'landscape667') {
      await cdp.screenshot(screenshotsDir, `span_active_${vp.key}.png`);
    }
    results[vp.key] = { scroll: `${m.scrollWidth}x${m.scrollHeight}` };
  }
  await setViewport(cdp, 430, 820, true);
  return results;
}

/**
 * Verifies the 8-tab How to Play rules guide (including Install), reset briefings action,
 * first-run pre-run briefing dialog across 4 viewports in light/dark themes, and mid-run End Test abort cleanup.
 * Leaves the Span Test briefing dismissed in localStorage for verifySpanTest.
 */
export async function verifyModeBriefingsAndGuide(cdp, screenshotsDir) {
  await cdp.eval(`(() => {
    if (!localStorage.getItem('mnemonic:briefings:v1')) {
      localStorage.setItem('mnemonic:briefings:v1', JSON.stringify({ version: 1, dismissed: { classic: true } }));
    }
  })()`);
  await reloadAndWait(cdp, '#rules-guide-button');

  const isDarkInit = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  if (isDarkInit) {
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
  }

  // 1. Open How to Play guide via #rules-guide-button across viewports, inspect Install & Span Test tabs, and reset briefings
  await cdp.eval(`document.querySelector('#rules-guide-button')?.click()`);
  await sleep(250);
  const guideInit = await cdp.eval(`({
    title: document.querySelector('app-mode-briefing-dialog .briefing-dialog-title')?.textContent?.trim() || '',
    tabCount: document.querySelectorAll('app-mode-briefing-dialog .guide-tab').length,
    hasReset: Boolean(document.querySelector('#reset-briefings-button')),
  })`);
  assert.equal(guideInit.title, 'How to Play');
  assert.equal(guideInit.tabCount, 8);
  assert.equal(guideInit.hasReset, true);
  await cdp.eval(`document.querySelector('#guide-tab-install')?.click()`);
  await sleep(100);
  assert.equal(
    await cdp.eval(`document.querySelector('#guide-tab-install')?.getAttribute('aria-selected')`),
    'true',
    'Install guide tab should be selected after click'
  );
  assert.ok(
    (await cdp.eval(`document.querySelector('app-mode-briefing-dialog')?.textContent || ''`)).includes('Install on Phone'),
    'Install guide tab did not render Install on Phone'
  );
  await setViewport(cdp, 320, 568, true);
  await cdp.screenshot(screenshotsDir, 'guide_install_320.png');
  await setViewport(cdp, 430, 820, true);
  await cdp.eval(`document.querySelector('#guide-tab-span-test')?.click()`);
  await sleep(120);

  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    await assertDialogSurfaceAtCurrentViewport(cdp, 'app-mode-briefing-dialog', `guide-dialog@${vp.key}`, {
      requireScrollCheck: false,
      checkActionOverflow: true,
    });
    const tabsHeight = await cdp.eval(
      `Math.round(document.querySelector('app-mode-briefing-dialog .guide-tabs')?.getBoundingClientRect()?.height || 0)`
    );
    assert.ok(tabsHeight >= 48, `Guide dialog .guide-tabs collapsed to ${tabsHeight}px at ${vp.key}`);
    await assertMinTouchTargets(cdp, `guide-dialog@${vp.key}`, [
      'app-mode-briefing-dialog .guide-tab',
      'app-mode-briefing-dialog .mat-mdc-dialog-actions button',
    ]);
    await verifyInlineIcons(cdp, `guide-dialog@${vp.key}`, {
      scope: 'app-mode-briefing-dialog',
      minCount: 0,
      iconFreeSelectors: ['.guide-tab', '.briefing-badge', '#reset-briefings-button', '#briefing-close-button'],
    });
    if (vp.key === 'mobile320') {
      await cdp.screenshot(screenshotsDir, 'guide_dialog_320.png');
    }
  }

  await setViewport(cdp, 430, 820, true);
  await cdp.eval(`document.querySelector('#reset-briefings-button')?.click()`);
  await sleep(120);
  assert.equal(await cdp.eval(`localStorage.getItem('mnemonic:briefings:v1')`), null);
  await cdp.eval(`document.querySelector('#briefing-close-button')?.click()`);
  await sleep(250);

  // 2. First-time Span Test pre-run briefing: light/dark contrast, 4 viewports, then start & abort
  await cdp.eval(`document.querySelector('#span-test-button')?.click()`);
  await sleep(250);
  assert.equal(
    await cdp.eval(`document.querySelector('app-mode-briefing-dialog .briefing-dialog-title')?.textContent?.trim()`),
    'Adaptive Span Test'
  );

  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') {
      await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
      await sleep(350);
    }
    await measureContrastProbes(cdp, [
      { key: 'labelCr', selector: '.dont-show-label', minRatio: 4.5, label: `${theme} briefing checkbox label` },
      {
        key: 'borderCr',
        selector: '.dont-show-label',
        bgSelector: '.mat-mdc-dialog-surface',
        colorProp: 'borderTopColor',
        minRatio: 3.0,
        label: `${theme} briefing checkbox border`,
      },
      {
        key: 'summaryCr',
        selector: '.briefing-summary',
        bgSelector: '.briefing-card',
        minRatio: 4.5,
        label: `${theme} briefing summary`,
      },
    ]);

    for (const vp of RESPONSIVE_VIEWPORTS) {
      await setViewport(cdp, vp.width, vp.height, vp.mobile);
      await assertDialogSurfaceAtCurrentViewport(
        cdp,
        'app-mode-briefing-dialog',
        `briefing-${theme}@${vp.key}`,
        { requireScrollCheck: false, checkActionOverflow: false }
      );
      await assertMinTouchTargets(cdp, `briefing-${theme}@${vp.key}`, [
        '.dont-show-label',
        'app-mode-briefing-dialog button',
      ]);
      await assertButtonsNoWrapOrOverflow(cdp, `briefing-${theme}@${vp.key}`, 'app-mode-briefing-dialog button');
      if (theme === 'light' && vp.key === 'mobile320') {
        await cdp.screenshot(screenshotsDir, 'briefing_light_mobile320.png');
      }
      if (theme === 'dark' && vp.key === 'desktop1440') {
        await cdp.screenshot(screenshotsDir, 'briefing_dark_desktop1440.png');
      }
    }
  }

  await setViewport(cdp, 430, 820, true);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);

  await cdp.eval(`(() => {
    document.querySelector('#briefing-dont-show')?.click();
    document.querySelector('#briefing-start-button')?.click();
  })()`);
  await waitForMessage(cdp, 'Memorize');
  const firstStartState = await cdp.eval(`({
    tiles: document.querySelectorAll('button.tile').length,
    hud: document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim(),
    badge: document.querySelector('.span-test-badge')?.textContent?.trim(),
  })`);
  assert.equal(firstStartState.tiles, 16, 'Span Test must use a 4x4 grid');
  assert.match(firstStartState.hud, /ROUND 1 \/ 10.*SPAN 4.*TILES 0 \/ 4/i);
  assert.equal(firstStartState.badge, 'Span Test · Diagnostic');

  const activeViewports = await verifySpanActiveAbortLayout(cdp, screenshotsDir);
  await cdp.eval(`document.querySelector('#end-span-test-button')?.click()`);
  await sleep(120);
  const afterAbort = await cdp.eval(`({
    hasSetup: Boolean(document.querySelector('.setup-panel')),
    hasBoard: Boolean(document.querySelector('.board-stage')),
    stored: localStorage.getItem('mnemonic:span-test'),
  })`);
  assert.equal(afterAbort.hasSetup, true);
  assert.equal(afterAbort.hasBoard, false);
  assert.equal(afterAbort.stored, null, 'End Test mid-run must discard incomplete Span Test');

  return { guideVerified: true, activeViewports };
}

/**
 * Verifies #rules-guide-button on Span Test game-over opens directly on the Span Test tab,
 * scrolls the offscreen tab into view at 320px, and keeps focus on Close.
 */
export async function verifySpanOverGuideFocus(cdp) {
  await setViewport(cdp, 320, 568, true);
  await cdp.eval(`document.querySelector('#rules-guide-button')?.click()`);
  await sleep(250);
  const spanOverGuide = await cdp.eval(`({
    spanSelected: document.querySelector('#guide-tab-span-test')?.getAttribute('aria-selected'),
    tabsScrollLeft: document.querySelector('app-mode-briefing-dialog .guide-tabs')?.scrollLeft || 0,
    closeFocused: document.activeElement?.id === 'briefing-close-button',
  })`);
  assert.equal(spanOverGuide.spanSelected, 'true', 'Rules guide on Span Test over must open on Span Test tab');
  assert.ok(spanOverGuide.tabsScrollLeft > 0, 'Offscreen Span Test tab must scroll into view at 320px');
  assert.equal(spanOverGuide.closeFocused, true, 'Guide dialog must auto-focus Close instead of pulling scroll back to tab 1');
  await cdp.eval(`document.querySelector('#briefing-close-button')?.click()`);
  await sleep(200);
  await setViewport(cdp, 430, 820, true);
}
