import assert from 'node:assert/strict';
import { setViewport, sleep, waitForMessage } from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import { RESPONSIVE_VIEWPORTS, assertMinTouchTargets } from './responsive.mjs';
import { contrastRatio } from './theme.mjs';

async function verifyPracticeSetupContrast(cdp, expectedMode) {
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
    const toggle = document.querySelector('#practice-toggle-button');
    const track = document.querySelector('.practice-controls');
    const stepper = document.querySelector('#practice-level-up');
    const levelText = document.querySelector('.stepper-level');
    const metaText = document.querySelector('.stepper-meta');
    return {
      toggleTextFg: getComputedStyle(toggle).color,
      toggleBg: effectiveBg(toggle),
      trackBg: effectiveBg(track),
      stepperFg: getComputedStyle(stepper).color,
      stepperBg: effectiveBg(stepper),
      stepperBorder: getComputedStyle(stepper).borderTopColor,
      levelFg: getComputedStyle(levelText).color,
      metaFg: getComputedStyle(metaText).color,
    };
  })()`);

  const toggleTextCr = contrastRatio(probe.toggleTextFg, probe.toggleBg);
  const stepperFgCr = contrastRatio(probe.stepperFg, probe.stepperBg);
  const stepperBorderCr = contrastRatio(probe.stepperBorder, probe.trackBg);
  const levelCr = contrastRatio(probe.levelFg, probe.trackBg);
  const metaCr = contrastRatio(probe.metaFg, probe.trackBg);

  assert.ok(toggleTextCr >= 4.5, `${expectedMode} active practice toggle text contrast ${toggleTextCr}:1 < 4.5:1`);
  assert.ok(stepperFgCr >= 4.5, `${expectedMode} stepper button contrast ${stepperFgCr}:1 < 4.5:1`);
  assert.ok(stepperBorderCr >= 3.0, `${expectedMode} stepper border contrast ${stepperBorderCr}:1 < 3.0:1`);
  assert.ok(levelCr >= 4.5, `${expectedMode} stepper level contrast ${levelCr}:1 < 4.5:1`);
  assert.ok(metaCr >= 4.5, `${expectedMode} stepper meta contrast ${metaCr}:1 < 4.5:1`);

  return { toggleTextCr, stepperFgCr, stepperBorderCr, levelCr, metaCr };
}

async function verifyPracticeSetupResponsive(cdp, screenshotsDir, theme) {
  const results = {};
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const m = await cdp.eval(`(() => {
      const hud = document.querySelector('.hud-panel')?.getBoundingClientRect();
      const setup = document.querySelector('.setup-panel')?.getBoundingClientRect();
      const desc = document.querySelector('.mode-description');
      const descDisplay = desc ? getComputedStyle(desc).display : 'none';
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        hudRight: hud?.right || 0,
        setupLeft: setup?.left || 0,
        descDisplay,
      };
    })()`);

    assert.ok(m.scrollWidth <= m.innerWidth, `practice-idle-${theme}@${vp.key} horizontal overflow: ${m.scrollWidth} > ${m.innerWidth}`);
    assert.ok(m.scrollHeight <= m.innerHeight, `practice-idle-${theme}@${vp.key} vertical overflow: ${m.scrollHeight} > ${m.innerHeight}`);
    if (vp.key === 'landscape667') {
      assert.ok(m.setupLeft >= m.hudRight - 2, `667x375 practice idle not two-column: setupLeft=${m.setupLeft} hudRight=${m.hudRight}`);
      assert.equal(m.descDisplay, 'none', '667x375 practice idle must hide .mode-description');
    }

    await assertMinTouchTargets(cdp, `practice-idle-${theme}@${vp.key}`, [
      'header button',
      '.mode-pill',
      'button.practice-toggle',
      'button.span-test-trigger',
      'button.rules-guide-trigger',
      '#practice-level-down',
      '#practice-level-up',
      '.game-actions button',
    ]);
    await verifyInlineIcons(cdp, `practice-idle-${theme}@${vp.key}`, {
      minCount: 9,
      requiredSelectors: [
        '#practice-toggle-button app-icon[data-icon="flask"] svg',
        '#span-test-button app-icon[data-icon="activity"] svg',
        '#rules-guide-button app-icon[data-icon="help"] svg',
        '#practice-level-down app-icon[data-icon="minus"] svg',
        '#practice-level-up app-icon[data-icon="plus"] svg',
      ],
      iconFreeSelectors: ['.app-title', '.stats', '.mode-pill', '.stepper-readout'],
    });
    await assertButtonsNoWrapOrOverflow(
      cdp,
      `practice-idle-${theme}@${vp.key}`,
      '.practice-toggle, .span-test-trigger, .rules-guide-trigger, .stepper-btn, .game-actions button'
    );

    if (theme === 'light') {
      await cdp.screenshot(screenshotsDir, `13_practice_setup_${vp.key}.png`);
    }
    results[vp.key] = { scroll: `${m.scrollWidth}x${m.scrollHeight}` };
  }
  await setViewport(cdp, 430, 820, true);
  return results;
}

const PRACTICE_VIEWPORTS = [
  ...RESPONSIVE_VIEWPORTS,
  { key: 'mobile390', width: 390, height: 664, mobile: true },
];

async function verifyPracticeActiveResponsive(cdp) {
  const results = {};
  for (const vp of PRACTICE_VIEWPORTS) {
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
    assert.ok(m.scrollWidth <= m.innerWidth, `practice-active@${vp.key} horizontal overflow: ${m.scrollWidth} > ${m.innerWidth}`);
    assert.ok(m.scrollHeight <= m.innerHeight, `practice-active@${vp.key} vertical overflow: ${m.scrollHeight} > ${m.innerHeight}`);
    if (vp.key === 'landscape667') {
      assert.ok(m.boardLeft >= m.hudRight - 2, `667x375 practice-active not two-column: boardLeft=${m.boardLeft} hudRight=${m.hudRight}`);
    }
    await assertMinTouchTargets(cdp, `practice-active@${vp.key}`, ['header button', '#end-practice-button']);
    await verifyInlineIcons(cdp, `practice-active@${vp.key}`, {
      minCount: 3,
      iconFreeSelectors: ['.app-title', '.stats', '.practice-badge', '#end-practice-button'],
    });
    results[vp.key] = { scroll: `${m.scrollWidth}x${m.scrollHeight}` };
  }
  await setViewport(cdp, 430, 820, true);
  return results;
}

async function verifyPracticeReviewResponsive(cdp, screenshotsDir, label, shotPrefix) {
  const results = {};
  for (const vp of PRACTICE_VIEWPORTS) {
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

    assert.ok(m.scrollWidth <= m.innerWidth, `${label}@${vp.key} horizontal overflow: ${m.scrollWidth} > ${m.innerWidth}`);
    assert.ok(m.scrollHeight <= m.innerHeight, `${label}@${vp.key} vertical overflow: ${m.scrollHeight} > ${m.innerHeight}`);
    if (vp.key === 'landscape667') {
      assert.ok(m.boardLeft >= m.hudRight - 2, `667x375 ${label} not two-column: boardLeft=${m.boardLeft} hudRight=${m.hudRight}`);
    }

    await assertMinTouchTargets(cdp, `${label}@${vp.key}`, [
      'header button',
      '#practice-same-level-button',
      '#practice-change-setup-button',
    ]);
    await verifyInlineIcons(cdp, `${label}@${vp.key}`, {
      minCount: 5,
      requiredSelectors: [
        '#practice-same-level-button app-icon[data-icon="retry"] svg',
        '#practice-change-setup-button app-icon[data-icon="sliders"] svg',
      ],
      iconFreeSelectors: ['.app-title', '.stats', '.practice-badge'],
    });
    await assertButtonsNoWrapOrOverflow(
      cdp,
      `${label}@${vp.key}`,
      '#practice-same-level-button, #practice-change-setup-button'
    );

    if (shotPrefix && vp.key !== 'mobile390') {
      await cdp.screenshot(screenshotsDir, `${shotPrefix}_${vp.key}.png`);
    }
    results[vp.key] = { scroll: `${m.scrollWidth}x${m.scrollHeight}` };
  }
  await setViewport(cdp, 430, 820, true);
  return results;
}

export async function verifyPracticeSandbox(cdp, screenshotsDir) {
  // Reload cleanly into idle state while keeping existing stats/daily localStorage intact
  await cdp.eval(`window.__beforePracticeInit = true`);
  await cdp.send('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 40; i++) {
    try {
      const ready = await cdp.eval(`!window.__beforePracticeInit && Boolean(document.querySelector('#practice-toggle-button'))`);
      if (ready) break;
    } catch {
      // Ignore navigation destruction
    }
    await sleep(150);
  }
  const storageSnapshot = await cdp.eval(`({
    statsV4: localStorage.getItem('mnemonic:stats:v4'),
    dailyV1: localStorage.getItem('mnemonic:daily:v1'),
  })`);

  // 1. Toggle Practice ON, verify flask icon, HUD, CTA, and mode-aware ms hints
  const initialHints = await cdp.eval(
    `[...document.querySelectorAll('.speed-pill-hint')].map(el => el.textContent.trim())`
  );
  assert.deepEqual(initialHints, ['950 ms', '700 ms', '450 ms']);
  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:nth-child(4)')?.click()`);
  await sleep(80);
  const flashHints = await cdp.eval(
    `[...document.querySelectorAll('.speed-pill-hint')].map(el => el.textContent.trim())`
  );
  assert.deepEqual(flashHints, ['1300 ms', '1000 ms', '650 ms']);
  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:first-child')?.click()`);
  await sleep(80);

  await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
  await sleep(150);
  const initialPractice = await cdp.eval(`({
    checked: document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked'),
    hasFlask: Boolean(document.querySelector('#practice-toggle-button app-icon[data-icon="flask"] svg')),
    hasProgressive: Boolean(document.querySelector('button.progressive-toggle')),
    cta: document.querySelector('#start-primary-button')?.textContent?.trim(),
    readout: document.querySelector('.stepper-readout')?.textContent?.replace(/\\s+/g, ' ').trim(),
    hud: document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim(),
  })`);
  assert.equal(initialPractice.checked, 'true');
  assert.equal(initialPractice.hasFlask, true);
  assert.equal(initialPractice.hasProgressive, false);
  assert.equal(initialPractice.cta, 'Start Practice');
  assert.equal(initialPractice.readout, 'Level 3 4×4 · 5 tiles');
  assert.match(initialPractice.hud, /LEVEL 3.*GRID 4×4.*SCORE 0.*TILES 0 \/ 5/i);

  // 2. Test stepper bounds and reload persistence
  await cdp.eval(`document.querySelector('#practice-level-down')?.click()`);
  await cdp.eval(`document.querySelector('#practice-level-down')?.click()`);
  await sleep(100);
  const atMin = await cdp.eval(`({
    downDisabled: document.querySelector('#practice-level-down')?.disabled,
    readout: document.querySelector('.stepper-readout')?.textContent?.replace(/\\s+/g, ' ').trim(),
  })`);
  assert.equal(atMin.downDisabled, true);
  assert.equal(atMin.readout, 'Level 1 3×3 · 3 tiles');

  await cdp.eval(`document.querySelector('#practice-level-up')?.click()`);
  await sleep(100);
  assert.equal(await cdp.eval(`localStorage.getItem('mnemonic:practice-level')`), '2');

  await cdp.eval(`window.__beforePracticeReload = true`);
  await cdp.send('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 40; i++) {
    try {
      const ready = await cdp.eval(`!window.__beforePracticeReload && Boolean(document.querySelector('#practice-toggle-button'))`);
      if (ready) break;
    } catch {
      // Ignore navigation destruction
    }
    await sleep(150);
  }
  assert.equal(await cdp.eval(`document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked')`), 'false');
  await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
  await sleep(150);
  const reloadedReadout = await cdp.eval(`document.querySelector('.stepper-readout')?.textContent?.replace(/\\s+/g, ' ').trim()`);
  assert.equal(reloadedReadout, 'Level 2 3×3 · 4 tiles');

  // Step down to Level 1 for 3x3 / 3-tile test run
  await cdp.eval(`document.querySelector('#practice-level-down')?.click()`);
  await sleep(100);

  // 3. Light + dark contrast & responsive verification with Practice expanded
  const isDarkNow = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  if (isDarkNow) {
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
  }
  const lightSetupContrast = await verifyPracticeSetupContrast(cdp, 'light');
  const lightSetupResponsive = await verifyPracticeSetupResponsive(cdp, screenshotsDir, 'light');

  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  const darkSetupContrast = await verifyPracticeSetupContrast(cdp, 'dark');
  const darkSetupResponsive = await verifyPracticeSetupResponsive(cdp, screenshotsDir, 'dark');

  // 4. Switch to Reverse mode (Practice stays open) at Speed preset and Start Practice
  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:nth-child(2)')?.click()`);
  await cdp.eval(`document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.click()`);
  await sleep(100);
  assert.equal(
    await cdp.eval(`document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked')`),
    'true',
    'Practice toggle must stay open across mode switches'
  );

  await cdp.eval(`
    window.__recordedSeq = [];
    if (window.__practiceObs) window.__practiceObs.disconnect();
    window.__practiceObs = new MutationObserver(() => {
      const lit = [...document.querySelectorAll('button.tile.lit')].map(b => Number(b.dataset.tileId));
      if (lit.length === 1 && window.__recordedSeq[window.__recordedSeq.length - 1] !== lit[0]) {
        window.__recordedSeq.push(lit[0]);
      }
    });
    window.__practiceObs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    document.querySelector('#start-primary-button')?.click();
  `);
  for (let i = 0; i < 20; i++) {
    if (await cdp.eval(`Boolean(document.querySelector('#briefing-start-button'))`)) break;
    await sleep(80);
  }
  await cdp.eval(`
    (() => {
      const cb = document.querySelector('#briefing-dont-show');
      if (cb && !cb.checked) cb.click();
      document.querySelector('#briefing-start-button')?.click();
    })()
  `);
  await waitForMessage(cdp, 'Memorize');
  const activePlayCheck = await cdp.eval(`({
    badge: document.querySelector('.practice-badge')?.textContent?.trim(),
    hasEndBtn: Boolean(document.querySelector('#end-practice-button')),
  })`);
  assert.equal(activePlayCheck.badge, 'Practice · Unranked');
  assert.equal(activePlayCheck.hasEndBtn, true);
  await assertMinTouchTargets(cdp, 'practice-active', ['#end-practice-button']);

  await waitForMessage(cdp, 'Your turn');
  const reverseHint = await cdp.eval(`document.querySelector('.message')?.textContent?.trim() || ''`);
  assert.match(reverseHint, /Triple score in reverse order!/);
  const activeResponsive = await verifyPracticeActiveResponsive(cdp);
  const seq1 = await cdp.eval(`window.__recordedSeq`);
  assert.equal(seq1.length, 3, `Expected 3 tiles in Practice Lvl 1, got ${JSON.stringify(seq1)}`);

  // Win round 1 in Reverse mode
  for (const id of [...seq1].reverse()) {
    await cdp.eval(`document.querySelector('button[data-tile-id="${id}"]')?.click()`);
  }
  await waitForMessage(cdp, 'Level 1 Cleared!');
  await sleep(150);

  const winReviewState = await cdp.eval(`({
    hasDialog: Boolean(document.querySelector('app-game-over-dialog')),
    hits: document.querySelectorAll('button.tile.correct-clicked').length,
    orders: [...document.querySelectorAll('.tile-order')].map(el => el.textContent.trim()).sort(),
    hud: document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim(),
    streak: document.querySelector('.streak-badge')?.textContent?.trim(),
  })`);
  assert.equal(winReviewState.hasDialog, false, 'Practice win must not open GameOverDialog');
  assert.equal(winReviewState.hits, 3);
  assert.deepEqual(winReviewState.orders, ['1', '2', '3']);
  assert.match(winReviewState.hud, /LEVEL 1.*GRID 3×3.*SCORE 9.*TILES 3 \/ 3/i);
  assert.equal(winReviewState.streak, 'Streak 1');

  const winReviewResponsive = await verifyPracticeReviewResponsive(
    cdp,
    screenshotsDir,
    'practice-win-review',
    '14_practice_win'
  );

  // 5. Repeat same level and intentionally miss
  await cdp.eval(`window.__recordedSeq = [];`);
  await cdp.eval(`document.querySelector('#practice-same-level-button')?.click()`);
  await waitForMessage(cdp, 'Your turn');
  const seq2 = await cdp.eval(`window.__recordedSeq`);
  assert.equal(seq2.length, 3, `Expected 3 tiles on repeated Practice Lvl 1, got ${JSON.stringify(seq2)}`);

  const wrongTile = await cdp.eval(`
    [...document.querySelectorAll('button[data-tile-id]')]
      .map(b => Number(b.dataset.tileId))
      .find(id => !${JSON.stringify(seq2)}.includes(id))
  `);
  const revSeq2 = [...seq2].reverse();
  await cdp.eval(`document.querySelector('button[data-tile-id="${revSeq2[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${revSeq2[1]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${wrongTile}"]')?.click()`);
  await waitForMessage(cdp, 'Level 1 missed');
  await sleep(150);

  const missReviewState = await cdp.eval(`({
    hasDialog: Boolean(document.querySelector('app-game-over-dialog')),
    hits: document.querySelectorAll('button.tile.correct-clicked').length,
    missed: document.querySelectorAll('button.tile.correct-not-clicked').length,
    wrong: document.querySelectorAll('button.tile.incorrect-clicked').length,
    hud: document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim(),
    hasStreak: Boolean(document.querySelector('.streak-badge')),
  })`);
  assert.equal(missReviewState.hasDialog, false, 'Practice miss must not open GameOverDialog');
  assert.deepEqual(
    { hits: missReviewState.hits, missed: missReviewState.missed, wrong: missReviewState.wrong },
    { hits: 2, missed: 1, wrong: 1 }
  );
  assert.match(missReviewState.hud, /SCORE 9/i);
  assert.equal(missReviewState.hasStreak, false);

  const missReviewResponsive = await verifyPracticeReviewResponsive(
    cdp,
    screenshotsDir,
    'practice-miss-review',
    '15_practice_miss'
  );

  // 6. Reduced motion verification on Practice review and setup controls
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await sleep(80);
  const reducedReview = await cdp.eval(`({
    wrongTileAnim: getComputedStyle(document.querySelector('button.tile.incorrect-clicked')).animationName,
    actionsAnim: getComputedStyle(document.querySelector('.practice-actions')).animationName,
  })`);
  assert.equal(reducedReview.wrongTileAnim, 'none');
  assert.equal(reducedReview.actionsAnim, 'none');

  // 7. Change Level / Mode returns cleanly to idle with Practice open, then test End Practice mid-playback
  await cdp.eval(`document.querySelector('#practice-change-setup-button')?.click()`);
  await sleep(120);
  const reducedSetup = await cdp.eval(`({
    practiceOpen: document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked'),
    toggleDur: getComputedStyle(document.querySelector('#practice-toggle-button')).transitionDuration,
    stepperDur: getComputedStyle(document.querySelector('#practice-level-up')).transitionDuration,
    controlsAnim: getComputedStyle(document.querySelector('.practice-controls')).animationName,
  })`);
  assert.equal(reducedSetup.practiceOpen, 'true');
  assert.equal(reducedSetup.toggleDur, '0s');
  assert.equal(reducedSetup.stepperDur, '0s');
  assert.equal(reducedSetup.controlsAnim, 'none');
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });

  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:first-child')?.click()`);
  await cdp.eval(`document.querySelector('#start-primary-button')?.click()`);
  await waitForMessage(cdp, 'Memorize');
  await cdp.eval(`document.querySelector('#end-practice-button')?.click()`);
  await sleep(120);
  const afterEndPractice = await cdp.eval(`({
    hasSetup: Boolean(document.querySelector('.setup-panel')),
    hasBoard: Boolean(document.querySelector('.board-stage')),
    practiceOpen: document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked'),
    statsV4: localStorage.getItem('mnemonic:stats:v4'),
    dailyV1: localStorage.getItem('mnemonic:daily:v1'),
  })`);
  assert.equal(afterEndPractice.hasSetup, true);
  assert.equal(afterEndPractice.hasBoard, false);
  assert.equal(afterEndPractice.practiceOpen, 'true');
  assert.equal(afterEndPractice.statsV4, storageSnapshot.statsV4, 'Practice must not write StatsService storage');
  assert.equal(afterEndPractice.dailyV1, storageSnapshot.dailyV1, 'Practice must not write DailyChallengeService storage');

  return {
    lightSetupContrast,
    darkSetupContrast,
    lightSetupResponsive,
    darkSetupResponsive,
    activeResponsive,
    winReviewResponsive,
    missReviewResponsive,
    persistenceVerified: true,
    storageIsolated: true,
  };
}
