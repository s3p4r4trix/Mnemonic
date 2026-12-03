import assert from 'node:assert/strict';
import { setViewport, sleep } from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';

export const RESPONSIVE_VIEWPORTS = [
  { key: 'mobile320', width: 320, height: 568, mobile: true },
  { key: 'mobile390', width: 390, height: 664, mobile: true },
  { key: 'landscape667', width: 667, height: 375, mobile: true },
  { key: 'desktop1440', width: 1440, height: 900, mobile: false },
];

export const PIXEL_10_VIEWPORT = { key: 'pixel412', width: 412, height: 915, mobile: true };

export async function assertMinTouchTargets(cdp, contextLabel, selectors) {
  const probe = await cdp.eval(`(() => {
    const selectors = ${JSON.stringify(selectors)};
    const bad = [];
    const missing = [];
    for (const sel of selectors) {
      let matched = 0;
      for (const el of document.querySelectorAll(sel)) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        matched++;
        if (r.width < 43.9 || r.height < 43.9) {
          bad.push({
            sel,
            text: (el.innerText || el.getAttribute('aria-label') || el.id || '').trim().slice(0, 32),
            w: Number(r.width.toFixed(1)),
            h: Number(r.height.toFixed(1)),
          });
        }
      }
      if (matched === 0) missing.push(sel);
    }
    return { bad, missing };
  })()`);
  assert.deepEqual(
    probe.missing,
    [],
    `${contextLabel}: touch-target selectors matched no visible elements: ${JSON.stringify(probe.missing)}`
  );
  assert.deepEqual(
    probe.bad,
    [],
    `${contextLabel}: touch targets smaller than 44px: ${JSON.stringify(probe.bad)}`
  );
}

/**
 * Verifies a dialog surface stays within viewport bounds without overflow or clipped actions.
 */
export async function assertDialogSurfaceAtCurrentViewport(
  cdp,
  tagName,
  contextLabel,
  { requireScrollCheck = true, checkActionOverflow = true } = {}
) {
  const probe = await cdp.eval(`(() => {
    const dialog = document.querySelector(${JSON.stringify(tagName)});
    const overlay = document.querySelector('.cdk-overlay-container');
    const surface = dialog?.closest('.mat-mdc-dialog-surface');
    const content = dialog?.querySelector('.mat-mdc-dialog-content');
    const actions = [...(dialog?.querySelectorAll('.mat-mdc-dialog-actions button') || [])];
    if (!dialog || !overlay || !surface || !content) return null;
    const or = overlay.getBoundingClientRect();
    const sr = surface.getBoundingClientRect();
    const actionChecks = actions.map((btn) => {
      const br = btn.getBoundingClientRect();
      return {
        text: btn.textContent.trim(),
        insideSurface:
          br.top >= sr.top - 0.5 &&
          br.bottom <= sr.bottom + 0.5 &&
          br.left >= sr.left - 0.5 &&
          br.right <= sr.right + 0.5,
        insideViewport:
          br.top >= 0 &&
          br.bottom <= window.innerHeight + 0.5 &&
          br.left >= 0 &&
          br.right <= window.innerWidth + 0.5,
        overflowX: btn.scrollWidth > btn.clientWidth + 1,
        wrappedTall: br.height > 50,
      };
    });
    const prevTop = content.scrollTop;
    let canScroll = false;
    if (content.scrollHeight > content.clientHeight + 1) {
      content.scrollTop = 32;
      canScroll = content.scrollTop > 0;
      content.scrollTop = prevTop;
    }
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      clientWidth: document.documentElement.clientWidth,
      clientHeight: document.documentElement.clientHeight,
      docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
      overlay: { top: or.top, left: or.left, bottom: or.bottom, right: or.right },
      surface: { top: sr.top, left: sr.left, bottom: sr.bottom, right: sr.right },
      contentScrollable: content.scrollHeight <= content.clientHeight + 1 || canScroll,
      contentHasOverflowY: content.scrollHeight > content.clientHeight + 1,
      contentOverflowX: content.scrollWidth > content.clientWidth + 1,
      actionChecks,
    };
  })()`);

  assert.ok(probe, `${contextLabel}: ${tagName} missing`);
  assert.equal(probe.docOverflowX, false, `${contextLabel}: horizontal document overflow`);
  assert.equal(probe.contentOverflowX, false, `${contextLabel}: horizontal content overflow`);
  assert.ok(
    probe.overlay.top <= 0.5 &&
      probe.overlay.left <= 0.5 &&
      probe.overlay.bottom >= probe.clientHeight - 0.5 &&
      probe.overlay.right >= probe.clientWidth - 0.5,
    `${contextLabel}: .cdk-overlay-container does not fill viewport: ${JSON.stringify(probe.overlay)} vs ${probe.clientWidth}x${probe.clientHeight}`
  );
  assert.ok(
    probe.surface.top >= -0.5 &&
      probe.surface.left >= -0.5 &&
      probe.surface.bottom <= probe.innerHeight + 0.5 &&
      probe.surface.right <= probe.innerWidth + 0.5,
    `${contextLabel}: surface clipped outside viewport: ${JSON.stringify(probe.surface)}`
  );
  if (requireScrollCheck) {
    assert.equal(probe.contentScrollable, true, `${contextLabel}: dialog content failed scroll check`);
  }
  for (const ac of probe.actionChecks) {
    assert.ok(
      ac.insideSurface && ac.insideViewport,
      `${contextLabel}: action "${ac.text}" clipped: ${JSON.stringify(ac)}`
    );
    if (checkActionOverflow) {
      assert.equal(ac.overflowX, false, `${contextLabel}: action "${ac.text}" overflowed horizontally`);
      assert.equal(ac.wrappedTall, false, `${contextLabel}: action "${ac.text}" wrapped too tall`);
    }
  }

  return {
    surface: probe.surface,
    contentHasOverflowY: probe.contentHasOverflowY,
  };
}

export async function verifyModalAcrossViewports(
  cdp,
  tagName,
  screenshotsDir,
  shotPrefix,
  { viewports = RESPONSIVE_VIEWPORTS, extraChecks } = {}
) {
  const results = {};
  for (const vp of viewports) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    await sleep(80);
    const probe = await assertDialogSurfaceAtCurrentViewport(cdp, tagName, `${tagName}@${vp.key}`);
    if (tagName === 'app-game-over-dialog' && vp.key === 'desktop1440') {
      assert.equal(probe.contentHasOverflowY, false, 'GameOverDialog must not show an unnecessary scrollbar at 1440x900');
    }
    if (tagName === 'app-stats-dialog' && vp.key === 'landscape667') {
      assert.equal(probe.contentHasOverflowY, true, 'StatsDialog should scroll internally at 667x375');
    }

    await assertMinTouchTargets(cdp, `${tagName}@${vp.key}`, [
      `${tagName} button:not(.heatmap-cell)`,
    ]);
    await verifyInlineIcons(cdp, `${tagName}@${vp.key}`, {
      scope: tagName,
      minCount: tagName === 'app-game-over-dialog' ? 2 : 1,
      iconFreeSelectors:
        tagName === 'app-stats-dialog'
          ? ['.stats-mode-tab', '.metric-card']
          : ['.unranked-note'],
    });
    await assertButtonsNoWrapOrOverflow(
      cdp,
      `${tagName}@${vp.key}`,
      `${tagName} button:not(.heatmap-cell)`
    );

    if (tagName === 'app-stats-dialog' && vp.key === 'mobile320') {
      const tabsProbe = await cdp.eval(`(() => {
        const list = document.querySelector('.stats-mode-tabs');
        const tabs = [...document.querySelectorAll('.stats-mode-tab')];
        if (!list || tabs.length === 0) return null;
        const prevLeft = list.scrollLeft;
        list.scrollLeft = list.scrollWidth;
        const scrolled = list.scrollLeft > 0;
        list.scrollLeft = prevLeft;
        return {
          scrollable: list.scrollWidth > list.clientWidth,
          scrolled,
          truncated: tabs
            .filter((t) => t.scrollWidth > t.clientWidth + 1)
            .map((t) => ({ text: t.textContent.trim(), sw: t.scrollWidth, cw: t.clientWidth })),
        };
      })()`);
      assert.ok(tabsProbe, 'Missing .stats-mode-tabs at mobile320');
      assert.equal(tabsProbe.scrollable && tabsProbe.scrolled, true, 'Stats tabs must scroll horizontally at 320px');
      assert.deepEqual(tabsProbe.truncated, [], `Stats tab labels truncated at 320px: ${JSON.stringify(tabsProbe.truncated)}`);
    }

    if (extraChecks) {
      await extraChecks(cdp, vp);
    }

    await cdp.screenshot(screenshotsDir, `${shotPrefix}_${vp.key}.png`);
    results[vp.key] = {
      surfaceHeight: Math.round(probe.surface.bottom - probe.surface.top),
      scrollableContent: probe.contentHasOverflowY,
    };
  }

  await setViewport(cdp, 430, 820, true);
  return results;
}

export async function verifyResponsiveGameOverReview(cdp, screenshotsDir) {
  const results = {};
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const m = await cdp.eval(`(() => {
      const board = document.querySelector('.board-stage')?.getBoundingClientRect();
      const setup = document.querySelector('.setup-panel')?.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        board: board && { top: board.top, bottom: board.bottom, left: board.left, right: board.right },
        setup: setup && { top: setup.top, bottom: setup.bottom, left: setup.left, right: setup.right },
      };
    })()`);

    assert.ok(m.board && m.setup, `Missing board-stage or setup-panel on game over at ${vp.key}`);
    assert.ok(
      m.scrollWidth <= m.innerWidth,
      `${vp.key} game-over horizontal overflow: ${m.scrollWidth} > ${m.innerWidth}`
    );
    assert.ok(
      m.board.top < m.setup.top,
      `${vp.key} expected board above setup on game over: boardTop=${m.board.top} setupTop=${m.setup.top}`
    );
    if (vp.key === 'landscape667') {
      assert.ok(
        m.board.left >= m.setup.right - 2,
        `667x375 game-over expected board in col 2 beside setup: boardLeft=${m.board.left} setupRight=${m.setup.right}`
      );
    } else {
      assert.ok(
        m.board.bottom <= m.setup.top + 1,
        `${vp.key} expected review board completely above setup: boardBottom=${m.board.bottom} setupTop=${m.setup.top}`
      );
    }

    await assertMinTouchTargets(cdp, `over@${vp.key}`, [
      'header button',
      '.mode-pill',
      'button.practice-toggle',
      'button.decoys-toggle',
      'button.span-test-trigger',
      '#rules-guide-button',
      '.game-actions button',
    ]);
    await verifyInlineIcons(cdp, `over@${vp.key}`, {
      minCount: 10,
      requiredSelectors: [
        '.tile-badge-hit app-icon[data-icon="check"] svg',
        '.tile-badge-miss app-icon[data-icon="x"] svg',
        '#rules-guide-button app-icon[data-icon="help"] svg',
      ],
      iconFreeSelectors: ['.app-title', '.stats', '.mode-pill', '.practice-badge', '.decoys-badge'],
    });
    await assertButtonsNoWrapOrOverflow(
      cdp,
      `over@${vp.key}`,
      '.practice-toggle, .decoys-toggle, .span-test-trigger, .game-actions button'
    );
    await cdp.screenshot(screenshotsDir, `over_${vp.key}.png`);
    results[vp.key] = { boardTop: Math.round(m.board.top), setupTop: Math.round(m.setup.top) };
  }

  await setViewport(cdp, 430, 820, true);
  return results;
}

const IDLE_SHOT_NAMES = {
  light: {
    mobile320: '7_idle_320.png',
    mobile390: 'idle_light_mobile390.png',
    landscape667: '8_idle_landscape_667.png',
    desktop1440: '9_idle_desktop_1440.png',
  },
  dark: {
    mobile320: 'idle_dark_mobile320.png',
    mobile390: 'idle_dark_mobile390.png',
    landscape667: 'idle_dark_landscape667.png',
    desktop1440: 'idle_dark_desktop1440.png',
  },
};

export async function verifyResponsiveIdle(cdp, screenshotsDir, theme = 'light') {
  const results = {};

  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const m = await cdp.eval(`(() => {
      const header = document.querySelector('.app-header');
      const headerCs = header && getComputedStyle(header);
      const headerRect = header?.getBoundingClientRect();
      const titleRect = document.querySelector('.app-title')?.getBoundingClientRect();
      const statsRect = document.querySelector('.stats')?.getBoundingClientRect();
      const modeRect = document.querySelector('.mode-selector')?.getBoundingClientRect();
      const hudRect = document.querySelector('.hud-panel')?.getBoundingClientRect();
      const setupRect = document.querySelector('.setup-panel')?.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        headerInnerWidth: headerRect && headerCs
          ? headerRect.width - parseFloat(headerCs.paddingLeft) - parseFloat(headerCs.paddingRight)
          : 0,
        titleHeight: titleRect?.height || 0,
        statsRect: statsRect && { left: statsRect.left, right: statsRect.right, width: statsRect.width },
        modeWidth: modeRect?.width || 0,
        hudRight: hudRect?.right || 0,
        setupLeft: setupRect?.left || 0,
      };
    })()`);

    assert.ok(
      m.scrollWidth <= m.innerWidth,
      `${vp.key} idle horizontal overflow: ${m.scrollWidth} > ${m.innerWidth}`
    );
    assert.ok(
      m.scrollHeight <= m.innerHeight,
      `${vp.key} idle vertical overflow: ${m.scrollHeight} > ${m.innerHeight}`
    );

    if (vp.key === 'mobile320') {
      assert.ok(m.statsRect.left >= 12 && m.statsRect.right <= 308, `320px stats margins broken: ${JSON.stringify(m.statsRect)}`);
      assert.ok(Math.abs(m.statsRect.width - m.modeWidth) <= 2, `320px stats/mode width mismatch: ${m.statsRect.width} vs ${m.modeWidth}`);
      assert.ok(m.titleHeight <= 36, `320px title wrapped to height ${m.titleHeight}px`);
    } else if (vp.key === 'landscape667') {
      assert.ok(m.setupLeft >= m.hudRight - 2, `667x375 idle not two-column: setupLeft=${m.setupLeft} hudRight=${m.hudRight}`);
    } else if (vp.key === 'desktop1440') {
      assert.ok(Math.abs(m.statsRect.width - m.modeWidth) <= 2, `1440px stats/mode width mismatch: ${m.statsRect.width} vs ${m.modeWidth}`);
      assert.ok(Math.abs(m.headerInnerWidth - m.statsRect.width) <= 4, `1440px header/stats width mismatch: ${m.headerInnerWidth} vs ${m.statsRect.width}`);
    }

    await assertMinTouchTargets(cdp, `idle@${vp.key}`, [
      'header button',
      '.mode-pill',
      'button.practice-toggle',
      'button.decoys-toggle',
      'button.span-test-trigger',
      '#rules-guide-button',
      '.game-actions button',
    ]);
    await verifyInlineIcons(cdp, `idle-${theme}@${vp.key}`, {
      minCount: 8,
      requiredSelectors: ['#rules-guide-button app-icon[data-icon="help"] svg'],
      iconFreeSelectors: [
        '.app-title',
        '.stats',
        '.mode-pill',
        '.daily-badge',
        '.unranked-badge',
        '.practice-badge',
        '.decoys-badge',
      ],
    });
    await assertButtonsNoWrapOrOverflow(
      cdp,
      `idle-${theme}@${vp.key}`,
      '.practice-toggle, .decoys-toggle, .span-test-trigger, .game-actions button'
    );

    const shotName = IDLE_SHOT_NAMES[theme]?.[vp.key];
    if (shotName) {
      await cdp.screenshot(screenshotsDir, shotName);
    }
    results[vp.key] = {
      scroll: `${m.scrollWidth}x${m.scrollHeight}`,
      statsWidth: Math.round(m.statsRect.width),
    };
  }

  await setViewport(cdp, 430, 820, true);
  return results;
}

const GAMEPLAY_SHOT_NAMES = {
  mobile320: '10_play_320.png',
  mobile390: 'play_mobile390.png',
  landscape667: '11_play_landscape_667.png',
  desktop1440: '12_play_desktop_1440.png',
};

export async function verifyResponsiveGameplay(cdp, screenshotsDir) {
  const results = {};

  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const m = await cdp.eval(`(() => {
      const tileRect = document.querySelector('button.tile')?.getBoundingClientRect();
      const hudRect = document.querySelector('.hud-panel')?.getBoundingClientRect();
      const boardRect = document.querySelector('.board-stage')?.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        tileW: tileRect?.width || 0,
        tileH: tileRect?.height || 0,
        hudRight: hudRect?.right || 0,
        boardLeft: boardRect?.left || 0,
      };
    })()`);

    assert.ok(
      m.scrollWidth <= m.innerWidth,
      `${vp.key} gameplay horizontal overflow: ${m.scrollWidth} > ${m.innerWidth}`
    );
    assert.ok(
      m.scrollHeight <= m.innerHeight,
      `${vp.key} gameplay vertical overflow: ${m.scrollHeight} > ${m.innerHeight}`
    );
    assert.ok(
      Math.abs(m.tileW - m.tileH) <= 1,
      `${vp.key} tile not square: ${m.tileW}x${m.tileH}`
    );

    if (vp.key === 'landscape667') {
      assert.ok(m.boardLeft >= m.hudRight - 2, `667x375 play not two-column: boardLeft=${m.boardLeft} hudRight=${m.hudRight}`);
      assert.ok(m.tileW >= 70, `667x375 3x3 tile too small: ${m.tileW}px`);
    } else if (vp.key === 'desktop1440') {
      assert.ok(m.tileW >= 90, `1440x900 3x3 tile too small: ${m.tileW}px`);
    }

    await verifyInlineIcons(cdp, `gameplay@${vp.key}`, {
      minCount: 3,
      iconFreeSelectors: ['.app-title', '.stats', 'button.tile'],
    });

    const shotName = GAMEPLAY_SHOT_NAMES[vp.key];
    if (shotName) {
      await cdp.screenshot(screenshotsDir, shotName);
    }
    results[vp.key] = {
      scroll: `${m.scrollWidth}x${m.scrollHeight}`,
      tilePx: Math.round(m.tileW),
    };
  }

  await setViewport(cdp, 430, 820, true);
  return results;
}
