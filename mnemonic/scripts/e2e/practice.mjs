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
  waitForMessage,
} from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import { RESPONSIVE_VIEWPORTS, assertMinTouchTargets } from './responsive.mjs';
import { measureContrastProbes } from './theme.mjs';

async function verifyPracticeSetupContrast(cdp, expectedMode) {
  return measureContrastProbes(cdp, [
    {
      key: 'toggleTextCr',
      selector: '#practice-toggle-button',
      minRatio: 4.5,
      label: `${expectedMode} active practice toggle text`,
    },
    {
      key: 'stepperFgCr',
      selector: '#practice-level-up',
      minRatio: 4.5,
      label: `${expectedMode} stepper button`,
    },
    {
      key: 'stepperBorderCr',
      selector: '#practice-level-up',
      bgSelector: '.practice-controls',
      colorProp: 'borderTopColor',
      minRatio: 3.0,
      label: `${expectedMode} stepper border`,
    },
    {
      key: 'levelCr',
      selector: '.stepper-level',
      bgSelector: '.practice-controls',
      minRatio: 4.5,
      label: `${expectedMode} stepper level`,
    },
    {
      key: 'metaCr',
      selector: '.stepper-meta',
      bgSelector: '.practice-controls',
      minRatio: 4.5,
      label: `${expectedMode} stepper meta`,
    },
  ]);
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
      'button.decoys-toggle',
      'button.span-test-trigger',
      '#rules-guide-button',
      '#practice-level-down',
      '#practice-level-up',
      '.game-actions button',
    ]);
    await verifyInlineIcons(cdp, `practice-idle-${theme}@${vp.key}`, {
      minCount: 10,
      requiredSelectors: [
        '#practice-toggle-button app-icon[data-icon="flask"] svg',
        '#decoys-toggle-button app-icon[data-icon="zap"] svg',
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
      '.practice-toggle, .decoys-toggle, .span-test-trigger, .stepper-btn, .game-actions button'
    );

    if (theme === 'light' && vp.key !== 'mobile390') {
      await cdp.screenshot(screenshotsDir, `13_practice_setup_${vp.key}.png`);
    }
    results[vp.key] = { scroll: `${m.scrollWidth}x${m.scrollHeight}` };
  }
  await setViewport(cdp, 430, 820, true);
  return results;
}

async function verifyPracticeActiveResponsive(cdp) {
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
  await reloadAndWait(cdp, '#practice-toggle-button');
  const storageSnapshot = await cdp.eval(`({
    statsV6: localStorage.getItem('mnemonic:stats:v6'),
    dailyV1: localStorage.getItem('mnemonic:daily:v1'),
  })`);

  // 1. Toggle Practice ON, verify flask icon, HUD, CTA, and mode-aware ms hints
  const initialHints = await cdp.eval(
    `[...document.querySelectorAll('.speed-pill-hint')].map(el => el.textContent.trim())`
  );
  assert.deepEqual(initialHints, ['950 ms · x0.8', '700 ms · x1', '450 ms · x1.25']);
  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:nth-child(4)')?.click()`);
  await sleep(80);
  const flashHints = await cdp.eval(
    `[...document.querySelectorAll('.speed-pill-hint')].map(el => el.textContent.trim())`
  );
  assert.deepEqual(flashHints, ['1300 ms · x0.8', '1000 ms · x1', '650 ms · x1.25']);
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
  assert.equal(initialPractice.readout, 'Level 3 3×3 · 5 tiles');
  assert.match(initialPractice.hud, /LEVEL 3.*GRID 3×3.*SCORE 0.*TILES 0 \/ 5/i);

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

  await reloadAndWait(cdp, '#practice-toggle-button');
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

  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click();`);
  await dismissBriefingIfOpen(cdp, { waitForOpen: true, waitForMemorize: true });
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
  const seq1 = await waitAndReadSequence(cdp, 3, { waitFor: null, label: 'Practice Lvl 1' });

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
  assert.match(winReviewState.hud, /LEVEL 1.*GRID 3×3.*SCORE 11.*TILES 3 \/ 3/i);
  assert.equal(winReviewState.streak, 'Streak 1');

  const winReviewResponsive = await verifyPracticeReviewResponsive(
    cdp,
    screenshotsDir,
    'practice-win-review',
    '14_practice_win'
  );

  // 5. Repeat same level and intentionally miss
  await clearAndTrigger(cdp, `document.querySelector('#practice-same-level-button')?.click();`);
  const seq2 = await waitAndReadSequence(cdp, 3, { label: 'Practice Lvl 1 repeat' });
  await disconnectSequenceRecorder(cdp);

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
  assert.match(missReviewState.hud, /SCORE 11/i);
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
    statsV6: localStorage.getItem('mnemonic:stats:v6'),
    dailyV1: localStorage.getItem('mnemonic:daily:v1'),
  })`);
  assert.equal(afterEndPractice.hasSetup, true);
  assert.equal(afterEndPractice.hasBoard, false);
  assert.equal(afterEndPractice.practiceOpen, 'true');
  assert.equal(afterEndPractice.statsV6, storageSnapshot.statsV6, 'Practice must not write StatsService storage');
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
