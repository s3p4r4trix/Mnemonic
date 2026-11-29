import assert from 'node:assert/strict';
import { setViewport, sleep, waitForMessage } from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import { RESPONSIVE_VIEWPORTS, assertMinTouchTargets } from './responsive.mjs';
import { contrastRatio } from './theme.mjs';

const SPAN_VIEWPORTS = [
  ...RESPONSIVE_VIEWPORTS,
  { key: 'mobile390', width: 390, height: 664, mobile: true },
];

async function verifySpanTriggerContrast(cdp, expectedMode) {
  const probe = await cdp.eval(`(() => {
    function parse(str) {
      const m = str && str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
      return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
    }
    function blend(fg, bg) {
      const a = fg.a;
      return {
        r: Math.round(fg.r * a + bg.r * (1 - a)),
        g: Math.round(fg.g * a + bg.g * (1 - a)),
        b: Math.round(fg.b * a + bg.b * (1 - a)),
        a: 1,
      };
    }
    function effectiveBg(el) {
      const layers = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const bg = parse(getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0) layers.push(bg);
        cur = cur.parentElement;
      }
      let out = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        out = layers[i].a >= 0.99 ? layers[i] : blend(layers[i], out);
      }
      return 'rgb(' + out.r + ', ' + out.g + ', ' + out.b + ')';
    }
    const btn = document.querySelector('#span-test-button');
    return {
      fg: getComputedStyle(btn).color,
      bg: effectiveBg(btn),
      border: getComputedStyle(btn).borderTopColor,
      bodyBg: getComputedStyle(document.body).backgroundColor,
    };
  })()`);

  const textCr = contrastRatio(probe.fg, probe.bg);
  const borderCr = contrastRatio(probe.border, probe.bodyBg);
  assert.ok(textCr >= 4.5, `${expectedMode} #span-test-button text contrast ${textCr}:1 < 4.5:1`);
  assert.ok(borderCr >= 3.0, `${expectedMode} #span-test-button border contrast ${borderCr}:1 < 3.0:1`);
  return { textCr, borderCr };
}

async function verifySpanDialogContrast(cdp, theme) {
  const probe = await cdp.eval(`(() => {
    function parse(str) {
      const m = str && str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
      return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
    }
    function blend(fg, bg) {
      const a = fg.a;
      return {
        r: Math.round(fg.r * a + bg.r * (1 - a)),
        g: Math.round(fg.g * a + bg.g * (1 - a)),
        b: Math.round(fg.b * a + bg.b * (1 - a)),
        a: 1,
      };
    }
    function effectiveBg(el) {
      const layers = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const bg = parse(getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0) layers.push(bg);
        cur = cur.parentElement;
      }
      let out = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        out = layers[i].a >= 0.99 ? layers[i] : blend(layers[i], out);
      }
      return 'rgb(' + out.r + ', ' + out.g + ', ' + out.b + ')';
    }
    const hero = document.querySelector('app-span-test-dialog .hero-value');
    const disclaimer = document.querySelector('app-span-test-dialog .educational-disclaimer');
    const select = document.querySelector('#span-age-bracket');
    const figure = select?.closest('.chart-figure');
    return {
      heroFg: getComputedStyle(hero).color,
      heroBg: effectiveBg(hero),
      disclaimerFg: getComputedStyle(disclaimer).color,
      disclaimerBg: effectiveBg(disclaimer),
      selectFg: getComputedStyle(select).color,
      selectBg: effectiveBg(select),
      selectBorder: getComputedStyle(select).borderTopColor,
      figureBg: effectiveBg(figure),
    };
  })()`);

  const heroCr = contrastRatio(probe.heroFg, probe.heroBg);
  const disclaimerCr = contrastRatio(probe.disclaimerFg, probe.disclaimerBg);
  const selectTextCr = contrastRatio(probe.selectFg, probe.selectBg);
  const selectBorderCr = contrastRatio(probe.selectBorder, probe.figureBg);

  assert.ok(heroCr >= 4.5, `${theme} SpanTestDialog hero contrast ${heroCr}:1 < 4.5:1`);
  assert.ok(disclaimerCr >= 4.5, `${theme} SpanTestDialog disclaimer contrast ${disclaimerCr}:1 < 4.5:1`);
  assert.ok(selectTextCr >= 4.5, `${theme} SpanTestDialog select text contrast ${selectTextCr}:1 < 4.5:1`);
  assert.ok(selectBorderCr >= 3.0, `${theme} SpanTestDialog select border contrast ${selectBorderCr}:1 < 3.0:1`);
  return { heroCr, disclaimerCr, selectTextCr, selectBorderCr };
}

async function verifySpanDialogViewports(cdp, screenshotsDir, theme) {
  const results = {};
  for (const vp of SPAN_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const probe = await cdp.eval(`(() => {
      const dialog = document.querySelector('app-span-test-dialog');
      const surface = dialog?.closest('.mat-mdc-dialog-surface');
      const content = dialog?.querySelector('.mat-mdc-dialog-content');
      const select = dialog?.querySelector('#span-age-bracket');
      const actions = [...(dialog?.querySelectorAll('.mat-mdc-dialog-actions button') || [])];
      if (!dialog || !surface || !content || !select) return null;
      const sr = surface.getBoundingClientRect();
      const selectRect = select.getBoundingClientRect();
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
        docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
        surface: { top: sr.top, left: sr.left, bottom: sr.bottom, right: sr.right },
        contentScrollable: content.scrollHeight <= content.clientHeight + 1 || canScroll,
        contentOverflowX: content.scrollWidth > content.clientWidth + 1,
        selectH: Number(selectRect.height.toFixed(1)),
        actionChecks,
      };
    })()`);

    assert.ok(probe, `app-span-test-dialog missing at ${theme}@${vp.key}`);
    assert.equal(probe.docOverflowX, false, `SpanTestDialog ${theme}@${vp.key} horizontal doc overflow`);
    assert.equal(probe.contentOverflowX, false, `SpanTestDialog ${theme}@${vp.key} horizontal content overflow`);
    assert.ok(
      probe.surface.top >= -0.5 &&
        probe.surface.left >= -0.5 &&
        probe.surface.bottom <= probe.innerHeight + 0.5 &&
        probe.surface.right <= probe.innerWidth + 0.5,
      `SpanTestDialog ${theme}@${vp.key} clipped: ${JSON.stringify(probe.surface)}`
    );
    assert.equal(probe.contentScrollable, true, `SpanTestDialog ${theme}@${vp.key} content not scrollable`);
    assert.ok(probe.selectH >= 43.9, `SpanTestDialog ${theme}@${vp.key} #span-age-bracket height ${probe.selectH} < 44px`);
    for (const ac of probe.actionChecks) {
      assert.ok(ac.insideSurface && ac.insideViewport, `SpanTestDialog ${theme}@${vp.key} action "${ac.text}" clipped`);
    }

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
      surfaceWidth: Math.round(probe.surface.right - probe.surface.left),
      surfaceHeight: Math.round(probe.surface.bottom - probe.surface.top),
    };
  }
  await setViewport(cdp, 430, 820, true);
  return results;
}

async function verifySpanActiveViewports(cdp, screenshotsDir) {
  const results = {};
  for (const vp of SPAN_VIEWPORTS) {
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

export async function verifySpanTest(cdp, screenshotsDir) {
  // Reload cleanly into light idle state while preserving existing stats/daily localStorage
  await cdp.eval(`window.__beforeSpanInit = true`);
  await cdp.send('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 40; i++) {
    try {
      const ready = await cdp.eval(`!window.__beforeSpanInit && Boolean(document.querySelector('#span-test-button'))`);
      if (ready) break;
    } catch {
      // Ignore navigation destruction
    }
    await sleep(150);
  }

  const isDarkInit = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  if (isDarkInit) {
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
  }

  const storageSnapshot = await cdp.eval(`({
    statsV2: localStorage.getItem('mnemonic:stats:v2'),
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
    for (const vp of SPAN_VIEWPORTS) {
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
        '#span-test-button',
        '#rules-guide-button',
      ]);
      await verifyInlineIcons(cdp, label, {
        minCount: 8,
        requiredSelectors: [
          '#span-test-button app-icon[data-icon="activity"] svg',
          '#rules-guide-button app-icon[data-icon="help"] svg',
        ],
        iconFreeSelectors: ['.app-title', '.stats', '.mode-pill'],
      });
      await assertButtonsNoWrapOrOverflow(
        cdp,
        label,
        '#practice-toggle-button, #span-test-button, #rules-guide-button'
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

  // 1b. Open How to Play guide via #rules-guide-button across viewports, switch to Span Test tab, and reset briefings
  await cdp.eval(`document.querySelector('#rules-guide-button')?.click()`);
  await sleep(250);
  const guideInit = await cdp.eval(`({
    title: document.querySelector('app-mode-briefing-dialog .briefing-dialog-title')?.textContent?.trim() || '',
    tabCount: document.querySelectorAll('app-mode-briefing-dialog .guide-tab').length,
    hasReset: Boolean(document.querySelector('#reset-briefings-button')),
  })`);
  assert.equal(guideInit.title, 'How to Play');
  assert.equal(guideInit.tabCount, 7);
  assert.equal(guideInit.hasReset, true);
  await cdp.eval(`document.querySelector('#guide-tab-span-test')?.click()`);
  await sleep(120);
  for (const vp of SPAN_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const probe = await cdp.eval(`(() => {
      const dialog = document.querySelector('app-mode-briefing-dialog');
      const surface = dialog?.closest('.mat-mdc-dialog-surface');
      const content = dialog?.querySelector('.mat-mdc-dialog-content');
      if (!dialog || !surface || !content) return null;
      const sr = surface.getBoundingClientRect();
      const actionIssues = [...dialog.querySelectorAll('.mat-mdc-dialog-actions button')].flatMap((btn) => {
        const br = btn.getBoundingClientRect();
        const issues = [];
        if (btn.scrollWidth > btn.clientWidth + 1) issues.push('overflow-x');
        if (br.height > 50) issues.push('wrapped-tall');
        if (br.top < sr.top - 0.5 || br.bottom > sr.bottom + 0.5) issues.push('surface-clip-y');
        if (br.left < sr.left - 0.5 || br.right > sr.right + 0.5) issues.push('surface-clip-x');
        return issues.length ? [{ text: btn.textContent.trim(), issues }] : [];
      });
      return {
        docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
        contentOverflowX: content.scrollWidth > content.clientWidth + 1,
        actionIssues,
        insideViewport:
          sr.top >= -0.5 &&
          sr.left >= -0.5 &&
          sr.bottom <= window.innerHeight + 0.5 &&
          sr.right <= window.innerWidth + 0.5,
      };
    })()`);
    assert.ok(probe, `Guide dialog missing at ${vp.key}`);
    assert.equal(probe.docOverflowX, false, `Guide dialog doc overflowX at ${vp.key}`);
    assert.equal(probe.contentOverflowX, false, `Guide dialog content overflowX at ${vp.key}`);
    assert.deepEqual(probe.actionIssues, [], `Guide dialog button issues at ${vp.key}: ${JSON.stringify(probe.actionIssues)}`);
    assert.equal(probe.insideViewport, true, `Guide dialog clipped at ${vp.key}`);
    const tabsHeight = await cdp.eval(`Math.round(document.querySelector('app-mode-briefing-dialog .guide-tabs')?.getBoundingClientRect()?.height || 0)`);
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

  // 2. First-time Span Test pre-run briefing: check 4 viewports in light & dark, checkbox contrast, then start & abort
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
    const cbContrast = await cdp.eval(`(() => {
      function parse(str) {
        const m = str && str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
        return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
      }
      const lbl = document.querySelector('.dont-show-label');
      const card = document.querySelector('.briefing-card');
      const surface = document.querySelector('app-mode-briefing-dialog')?.closest('.mat-mdc-dialog-surface');
      return {
        labelFg: getComputedStyle(lbl).color,
        labelBg: getComputedStyle(lbl).backgroundColor,
        labelBorder: getComputedStyle(lbl).borderTopColor,
        surfaceBg: getComputedStyle(surface).backgroundColor,
        summaryFg: getComputedStyle(document.querySelector('.briefing-summary')).color,
        cardBg: getComputedStyle(card).backgroundColor,
      };
    })()`);
    assert.ok(contrastRatio(cbContrast.labelFg, cbContrast.labelBg) >= 4.5, `${theme} briefing checkbox label < 4.5:1`);
    assert.ok(contrastRatio(cbContrast.labelBorder, cbContrast.surfaceBg) >= 3.0, `${theme} briefing checkbox border < 3.0:1`);
    assert.ok(contrastRatio(cbContrast.summaryFg, cbContrast.cardBg) >= 4.5, `${theme} briefing summary < 4.5:1`);

    for (const vp of SPAN_VIEWPORTS) {
      await setViewport(cdp, vp.width, vp.height, vp.mobile);
      const p = await cdp.eval(`(() => {
        const dialog = document.querySelector('app-mode-briefing-dialog');
        const surface = dialog?.closest('.mat-mdc-dialog-surface');
        const content = dialog?.querySelector('.mat-mdc-dialog-content');
        const sr = surface.getBoundingClientRect();
        return {
          docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
          contentOverflowX: content.scrollWidth > content.clientWidth + 1,
          insideViewport:
            sr.top >= -0.5 &&
            sr.left >= -0.5 &&
            sr.bottom <= window.innerHeight + 0.5 &&
            sr.right <= window.innerWidth + 0.5,
        };
      })()`);
      assert.equal(p.docOverflowX, false, `Pre-run briefing ${theme}@${vp.key} doc overflowX`);
      assert.equal(p.contentOverflowX, false, `Pre-run briefing ${theme}@${vp.key} content overflowX`);
      assert.equal(p.insideViewport, true, `Pre-run briefing ${theme}@${vp.key} clipped`);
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

  await cdp.eval(`
    (() => {
      document.querySelector('#briefing-dont-show')?.click();
      document.querySelector('#briefing-start-button')?.click();
    })()
  `);
  await waitForMessage(cdp, 'Memorize');
  const firstStartState = await cdp.eval(`({
    tiles: document.querySelectorAll('button.tile').length,
    hud: document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim(),
    badge: document.querySelector('.span-test-badge')?.textContent?.trim(),
  })`);
  assert.equal(firstStartState.tiles, 16, 'Span Test must use a 4x4 grid');
  assert.match(firstStartState.hud, /ROUND 1 \/ 10.*SPAN 4.*TILES 0 \/ 4/i);
  assert.equal(firstStartState.badge, 'Span Test · Diagnostic');

  const activeViewports = await verifySpanActiveViewports(cdp, screenshotsDir);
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

  // 3. Second launch skips dismissed briefing immediately and runs 10 rounds with SpanRoundDialog pauses
  const plan = [true, false, false, false, true, true, false, true, true, true];
  const expectedSpans = [4, 5, 4, 3, 2, 2, 3, 2, 2, 3];
  await cdp.eval(`
    window.__spanSeq = [];
    window.__spanMaxLit = 0;
    if (window.__spanObs) window.__spanObs.disconnect();
    window.__spanObs = new MutationObserver(() => {
      const lit = [...document.querySelectorAll('button.tile.lit')].map(b => Number(b.dataset.tileId));
      if (lit.length > window.__spanMaxLit) window.__spanMaxLit = lit.length;
      if (lit.length === 1 && window.__spanSeq[window.__spanSeq.length - 1] !== lit[0]) {
        window.__spanSeq.push(lit[0]);
      }
    });
    window.__spanObs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    document.querySelector('#span-test-button')?.click();
  `);
  await sleep(120);
  assert.equal(
    await cdp.eval(`Boolean(document.querySelector('app-mode-briefing-dialog'))`),
    false,
    'Dismissed Span Test briefing must not re-open on second launch'
  );

  for (let i = 0; i < plan.length; i++) {
    await waitForMessage(cdp, 'Your turn');
    const seq = await cdp.eval(`(() => {
      const s = window.__spanSeq;
      window.__spanSeq = [];
      return s;
    })()`);
    assert.equal(
      seq.length,
      expectedSpans[i],
      `Round ${i + 1}: expected ${expectedSpans[i]} flashed tiles, got ${JSON.stringify(seq)}`
    );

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
        const passRoundModal = await cdp.eval(`document.querySelector('app-span-round-dialog')?.innerText?.replace(/\\s+/g, ' ').trim() || ''`);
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
          for (const vp of SPAN_VIEWPORTS) {
            await setViewport(cdp, vp.width, vp.height, vp.mobile);
            const p = await cdp.eval(`(() => {
              const dialog = document.querySelector('app-span-round-dialog');
              const surface = dialog?.closest('.mat-mdc-dialog-surface');
              const sr = surface.getBoundingClientRect();
              return {
                docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
                insideViewport:
                  sr.top >= -0.5 &&
                  sr.left >= -0.5 &&
                  sr.bottom <= window.innerHeight + 0.5 &&
                  sr.right <= window.innerWidth + 0.5,
              };
            })()`);
            assert.equal(p.docOverflowX, false, `SpanRoundDialog ${theme}@${vp.key} doc overflowX`);
            assert.equal(p.insideViewport, true, `SpanRoundDialog ${theme}@${vp.key} clipped`);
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

      await cdp.eval(`document.querySelector('#span-next-round-button')?.click()`);
      await sleep(220);
    }
  }

  // Wait for Round 10 completion dialog
  for (let i = 0; i < 30; i++) {
    if (await cdp.eval(`Boolean(document.querySelector('app-span-test-dialog'))`)) break;
    await sleep(100);
  }
  await sleep(250);

  const maxSimultaneousLit = await cdp.eval(`(() => {
    window.__spanObs?.disconnect();
    return window.__spanMaxLit;
  })()`);
  assert.equal(maxSimultaneousLit, 1, `Strict sequential playback must never light > 1 tile simultaneously (saw ${maxSimultaneousLit})`);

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

  // 4. Verify dialog across all 4 viewports in both light and dark themes + age bracket selection
  const lightDialogContrast = await verifySpanDialogContrast(cdp, 'light');
  const lightDialogViewports = await verifySpanDialogViewports(cdp, screenshotsDir, 'light');

  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  const darkDialogContrast = await verifySpanDialogContrast(cdp, 'dark');
  const darkDialogViewports = await verifySpanDialogViewports(cdp, screenshotsDir, 'dark');

  await cdp.eval(`
    (() => {
      const sel = document.querySelector('#span-age-bracket');
      sel.value = '30-39';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()
  `);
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

  // 5. Reload page and verify persisted span + age bracket, then open Stats -> Span tab & Reset
  await cdp.eval(`window.__beforeSpanReload = true`);
  await cdp.send('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 40; i++) {
    try {
      const ready = await cdp.eval(`!window.__beforeSpanReload && Boolean(document.querySelector('#stats-button'))`);
      if (ready) break;
    } catch {
      // Ignore navigation destruction
    }
    await sleep(150);
  }

  const persisted = await cdp.eval(`({
    spanRaw: localStorage.getItem('mnemonic:span-test'),
    statsV2: localStorage.getItem('mnemonic:stats:v2'),
    dailyV1: localStorage.getItem('mnemonic:daily:v1'),
  })`);
  assert.ok(persisted.spanRaw, 'Span Test result must persist in localStorage');
  assert.equal(persisted.statsV2, storageSnapshot.statsV2, 'Span Test must not alter StatsService storage');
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
  for (const vp of SPAN_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const probe = await cdp.eval(`(() => {
      const dialog = document.querySelector('app-stats-dialog');
      const surface = dialog?.closest('.mat-mdc-dialog-surface');
      const content = dialog?.querySelector('.mat-mdc-dialog-content');
      if (!dialog || !surface || !content) return null;
      const sr = surface.getBoundingClientRect();
      return {
        iw: window.innerWidth,
        ih: window.innerHeight,
        docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
        contentOverflowX: content.scrollWidth > content.clientWidth + 1,
        insideViewport:
          sr.top >= -0.5 &&
          sr.left >= -0.5 &&
          sr.bottom <= window.innerHeight + 0.5 &&
          sr.right <= window.innerWidth + 0.5,
      };
    })()`);
    assert.ok(probe, `app-stats-dialog missing at ${vp.key}`);
    assert.equal(probe.docOverflowX, false, `Stats > Span doc overflowX at ${vp.key}`);
    assert.equal(probe.contentOverflowX, false, `Stats > Span content overflowX at ${vp.key}`);
    assert.equal(probe.insideViewport, true, `Stats > Span clipped at ${vp.key}`);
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

  // 6. Reduced motion verification on Span Test trigger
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
    activeViewports,
    lightDialogContrast,
    darkDialogContrast,
    lightDialogViewports,
    darkDialogViewports,
  };
}
