import assert from 'node:assert/strict';
import { blendRgba, extractPatternColor } from './a11y-metadata.mjs';
import {
  clearAndTrigger,
  disconnectSequenceRecorder,
  dismissBriefingIfOpen,
  installSequenceRecorder,
  readRecordedFeatureSequence,
  reloadAndWait,
  setViewport,
  sleep,
  waitAndReadSequence,
  waitForMessage,
} from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import {
  PIXEL_10_VIEWPORT,
  RESPONSIVE_VIEWPORTS,
  assertMinTouchTargets,
  verifyModalAcrossViewports,
} from './responsive.mjs';
import { contrastRatio, measureContrastProbes, measureElementContrast, parseRgbString } from './theme.mjs';

const FEATURE_IDS = ['circle', 'diamond', 'triangle', 'star'];

async function sampleSettledDualLitTile(cdp, themeLabel, screenshotsDir, shotName) {
  let sawLit = false;
  for (let i = 0; i < 160; i++) {
    if (await cdp.eval(`Boolean(document.querySelector('button.tile.lit[data-feature]'))`)) {
      sawLit = true;
      break;
    }
    await sleep(25);
  }
  assert.ok(sawLit, `${themeLabel}: timed out waiting for button.tile.lit[data-feature]`);

  await sleep(170);

  const probe = await cdp.eval(`(() => {
    const lit = document.querySelector('button.tile.lit[data-feature]');
    const idle = document.querySelector('button.tile:not(.lit):not(.decoy):not(.selected-by-player)');
    if (!lit || !idle) return null;
    const litCs = getComputedStyle(lit);
    const idleCs = getComputedStyle(idle);
    const feature = lit.getAttribute('data-feature') || '';
    const svg = lit.querySelector('.tile-feature-symbol app-icon svg');
    const svgRect = svg?.getBoundingClientRect();
    return {
      feature,
      litBg: litCs.backgroundColor,
      litColor: litCs.color,
      idleBg: idleCs.backgroundColor,
      ariaLabel: lit.getAttribute('aria-label') || '',
      hasFeatureSvg: Boolean(svg && svgRect && svgRect.width > 0 && svgRect.height > 0),
    };
  })()`);

  assert.ok(probe, `${themeLabel}: lit feature tile turned off before probe completed`);
  assert.ok(FEATURE_IDS.includes(probe.feature), `${themeLabel}: unexpected data-feature "${probe.feature}"`);
  assert.equal(probe.hasFeatureSvg, true, `${themeLabel}: lit tile missing feature SVG`);
  assert.match(probe.ariaLabel, /flashed (Circle|Diamond|Triangle|Star)$/i);

  const bgVsIdleCr = contrastRatio(probe.litBg, probe.idleBg);
  const symbolVsBgCr = contrastRatio(probe.litColor, probe.litBg);
  assert.ok(bgVsIdleCr >= 3.0, `${themeLabel} dual lit vs idle contrast was ${bgVsIdleCr}:1 (< 3.0:1)`);
  assert.ok(symbolVsBgCr >= 4.5, `${themeLabel} dual lit symbol contrast was ${symbolVsBgCr}:1 (< 4.5:1)`);

  await cdp.screenshot(screenshotsDir, shotName);
  return { feature: probe.feature, bgVsIdleCr, symbolVsBgCr };
}

async function measureFeaturePickerContrast(cdp, themeLabel) {
  const results = {};
  for (const id of FEATURE_IDS) {
    await cdp.eval(`document.querySelector('#feature-chip-${id}')?.click()`);
    await sleep(220);
    const activeCr = await measureElementContrast(cdp, `#feature-chip-${id}`, {
      minRatio: 4.5,
      label: `${themeLabel} active #feature-chip-${id}`,
    });
    const inactiveId = FEATURE_IDS.find((other) => other !== id);
    const inactiveProbes = await measureContrastProbes(cdp, [
      {
        key: 'label',
        selector: `#feature-chip-${inactiveId} .feature-chip-label`,
        bgSelector: `#feature-chip-${inactiveId}`,
        minRatio: 4.5,
        label: `${themeLabel} inactive #feature-chip-${inactiveId} label`,
      },
      {
        key: 'swatchIcon',
        selector: `#feature-chip-${inactiveId} .feature-chip-swatch`,
        minRatio: 4.5,
        label: `${themeLabel} inactive #feature-chip-${inactiveId} swatch icon`,
      },
    ]);
    results[id] = { activeCr, ...inactiveProbes };
  }
  await cdp.eval(`document.querySelector('#feature-chip-circle')?.click()`);
  await sleep(50);
  return results;
}

function rectsOverlap(a, b) {
  return a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
}

async function sampleMismatchContrast(cdp, label) {
  const raw = await cdp.eval(`(() => {
    const tile = document.querySelector('button.tile.incorrect-clicked.feature-mismatch');
    if (!tile) return null;
    const cs = getComputedStyle(tile);
    const order = tile.querySelector('.tile-order');
    const missSvg = tile.querySelector('.tile-badge-miss app-icon svg');
    const featSvg = tile.querySelector('.tile-badge-feature app-icon svg');
    return {
      bgImage: cs.backgroundImage,
      bgColor: cs.backgroundColor,
      orderColor: order ? getComputedStyle(order).color : null,
      missColor: missSvg ? getComputedStyle(missSvg).color : null,
      featColor: featSvg ? getComputedStyle(featSvg).color : null,
    };
  })()`);
  assert.ok(raw && raw.orderColor && raw.missColor && raw.featColor, `${label}: missing feature-mismatch elements`);
  const pat = extractPatternColor(raw.bgImage, `${label} mismatch`);
  const bg1x = blendRgba(pat, parseRgbString(raw.bgColor), pat.a);
  const bg2x = blendRgba(pat, bg1x, pat.a);
  const ratios = {
    order: contrastRatio(parseRgbString(raw.orderColor), bg2x),
    miss: contrastRatio(parseRgbString(raw.missColor), bg2x),
    feature: contrastRatio(parseRgbString(raw.featColor), bg2x),
  };
  for (const [part, cr] of Object.entries(ratios)) {
    assert.ok(cr >= 4.5, `${label} mismatch ${part} contrast was ${cr}:1 (< 4.5:1)`);
  }
  return { alpha: pat.a, ...ratios };
}

async function verifyMismatchContrastThemes(cdp, screenshotsDir) {
  const results = {};
  const startedDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  try {
    for (const theme of ['light', 'dark']) {
      const isDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
      if ((theme === 'dark') !== isDark) {
        await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
        await sleep(350);
      }
      await cdp.send('Emulation.setEmulatedMedia', { features: [] });
      await sleep(80);
      const normal = await sampleMismatchContrast(cdp, `${theme} default`);

      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-contrast', value: 'more' }],
      });
      await sleep(100);
      const highContrast = await sampleMismatchContrast(cdp, `${theme} prefers-contrast:more`);
      assert.ok(highContrast.alpha > normal.alpha, `${theme} mismatch pattern alpha did not rise under prefers-contrast:more`);

      await cdp.send('Emulation.setEmulatedMedia', { features: [] });
      await sleep(80);
      if (theme === 'dark') {
        await cdp.screenshot(screenshotsDir, '40b_dual_gameover_review_dark.png');
      }
      results[theme] = { normal, highContrast };
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    const isDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
    if (isDark !== startedDark) {
      await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
      await sleep(350);
    }
  }
  return results;
}

async function verifyDualGridSizesAndWrongTile(cdp) {
  const viewports = [
    RESPONSIVE_VIEWPORTS[0],
    RESPONSIVE_VIEWPORTS[1],
    PIXEL_10_VIEWPORT,
    RESPONSIVE_VIEWPORTS[2],
  ];

  // Check wrong-tile miss (no feature mismatch) vs missed targets on Level 1 (3x3) Practice
  await cdp.eval(`localStorage.setItem('mnemonic:practice-level', '1')`);
  await reloadAndWait(cdp, '.mode-selector');
  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:nth-child(5)')?.click()`);
  await cdp.eval(`document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.click()`);
  if (await cdp.eval(`document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked') !== 'true'`)) {
    await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
    await sleep(80);
  }
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click()`);
  await dismissBriefingIfOpen(cdp);
  const seq = await waitAndReadSequence(cdp, 3, { waitFor: 'Pick a feature', label: 'Dual Practice 3x3' });
  await disconnectSequenceRecorder(cdp);

  const wrongIds = await cdp.eval(`
    [...document.querySelectorAll('button[data-tile-id]')]
      .map((b) => Number(b.dataset.tileId))
      .filter((id) => !${JSON.stringify(seq)}.includes(id))
      .slice(0, 3)
  `);
  for (const id of wrongIds) {
    await cdp.eval(`document.querySelector('button[data-tile-id="${id}"]')?.click()`);
  }
  await waitForMessage(cdp, 'Review the sequence');
  const wrongTileCheck = await cdp.eval(`(() => {
    const wrongs = [...document.querySelectorAll('button.tile.incorrect-clicked')];
    const missed = [...document.querySelectorAll('button.tile.correct-not-clicked')];
    return {
      wrongCount: wrongs.length,
      anyMismatchClass: wrongs.some((el) => el.classList.contains('feature-mismatch')),
      anyOrder: wrongs.some((el) => Boolean(el.querySelector('.tile-order'))),
      anyFeatureBadge: wrongs.some((el) => Boolean(el.querySelector('.tile-badge-feature'))),
      allHaveX: wrongs.every((el) => Boolean(el.querySelector('.tile-badge-miss app-icon[data-icon="x"] svg'))),
      missedCount: missed.length,
      missedAllHaveFeature: missed.every((el) => Boolean(el.querySelector('.tile-badge-feature app-icon svg'))),
    };
  })()`);
  assert.deepEqual(wrongTileCheck, {
    wrongCount: 3,
    anyMismatchClass: false,
    anyOrder: false,
    anyFeatureBadge: false,
    allHaveX: true,
    missedCount: 3,
    missedAllHaveFeature: true,
  });
  await cdp.eval(`document.querySelector('#practice-change-setup-button')?.click()`);
  await sleep(150);

  // Verify 3x3 through 8x8 fit across 320x568, 390x664, 412x915, 667x375
  const gridFits = {};
  for (const [lvl, expectedSize] of [[1, '3'], [4, '4'], [10, '5'], [22, '6'], [34, '7'], [50, '8']]) {
    await cdp.eval(`localStorage.setItem('mnemonic:practice-level', '${lvl}')`);
    await reloadAndWait(cdp, '.mode-selector');
    await cdp.eval(`document.querySelector('.mode-selector .mode-pill:nth-child(5)')?.click()`);
    await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
    await sleep(80);
    await cdp.eval(`document.querySelector('#start-primary-button')?.click()`);
    await waitForMessage(cdp, 'Memorize');
    const vpMap = {};
    for (const vp of viewports) {
      await setViewport(cdp, vp.width, vp.height, vp.mobile);
      const m = await cdp.eval(`(() => {
        const grid = document.querySelector('.grid-container');
        const tile = document.querySelector('button.tile');
        const tr = tile?.getBoundingClientRect();
        const chips = [...document.querySelectorAll('.feature-chip')];
        return {
          gridSize: grid?.style.getPropertyValue('--grid-size') || '',
          overflowX: document.documentElement.scrollWidth > window.innerWidth,
          overflowY: document.documentElement.scrollHeight > window.innerHeight,
          tileW: tr?.width || 0,
          tileH: tr?.height || 0,
          chipRows: new Set(chips.map((c) => Math.round(c.getBoundingClientRect().top))).size,
          chipOverflow: chips.some((c) => c.scrollWidth > c.clientWidth + 1),
        };
      })()`);
      assert.equal(m.gridSize, expectedSize, `Level ${lvl}@${vp.key}: expected gridSize ${expectedSize}`);
      assert.equal(m.overflowX, false, `Dual ${expectedSize}x${expectedSize}@${vp.key} horizontal overflow`);
      assert.equal(m.overflowY, false, `Dual ${expectedSize}x${expectedSize}@${vp.key} vertical overflow`);
      assert.ok(Math.abs(m.tileW - m.tileH) <= 1, `Dual ${expectedSize}x${expectedSize}@${vp.key} tile not square`);
      assert.equal(m.chipRows, 1, `Dual ${expectedSize}x${expectedSize}@${vp.key} feature chips wrapped`);
      assert.equal(m.chipOverflow, false, `Dual ${expectedSize}x${expectedSize}@${vp.key} feature chip overflow`);
      vpMap[vp.key] = `${Math.round(m.tileW)}px`;
    }
    gridFits[`${expectedSize}x${expectedSize}`] = vpMap;
    await setViewport(cdp, 430, 820, true);
    await cdp.eval(`document.querySelector('#end-practice-button')?.click()`);
    await sleep(100);
  }
  await cdp.eval(`localStorage.removeItem('mnemonic:practice-level')`);
  return { wrongTileCheck, gridFits };
}

/**
 * Verifies Phase 4 Dual-Feature Recall (5th mode pill, color+symbol flash/input,
 * feature picker contrast & touch targets, keyboard shortcuts 1-4, 1x Replay,
 * wrong-feature rejection, Stats > Dual, and reduced motion).
 */
export async function verifyDualFeature(cdp, screenshotsDir) {
  await reloadAndWait(cdp, '.mode-selector');

  const isDarkInit = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  if (isDarkInit) {
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
  }
  if (await cdp.eval(`document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked') === 'true'`)) {
    await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
    await sleep(100);
  }
  if (await cdp.eval(`document.querySelector('#decoys-toggle-button')?.getAttribute('aria-checked') === 'true'`)) {
    await cdp.eval(`document.querySelector('#decoys-toggle-button')?.click()`);
    await sleep(100);
  }

  // 1. Select 5th mode pill (Dual) + Normal speed, verify 5-pill idle responsive layout at 320px & 667x375
  const modePills = await cdp.eval(`({
    count: document.querySelectorAll('.mode-selector .mode-pill').length,
    labels: [...document.querySelectorAll('.mode-selector .mode-pill')].map((b) => b.textContent.trim()),
  })`);
  assert.equal(modePills.count, 5);
  assert.deepEqual(modePills.labels, ['Classic', 'Reverse', 'Strict', 'Flash', 'Dual']);

  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:nth-child(5)')?.click()`);
  await cdp.eval(`document.querySelector('[aria-label="Speed preset"] button:nth-child(2)')?.click()`);
  await sleep(260);

  const dualIdleMeta = await cdp.eval(`({
    checked: document.querySelector('.mode-selector .mode-pill:nth-child(5)')?.getAttribute('aria-checked'),
    desc: document.querySelector('.mode-description')?.textContent?.trim() || '',
  })`);
  assert.equal(dualIdleMeta.checked, 'true');
  assert.match(dualIdleMeta.desc, /color and symbol/i);

  const idle320 = await (async () => {
    await setViewport(cdp, 320, 568, true);
    const m = await cdp.eval(`(() => {
      const pills = [...document.querySelectorAll('.mode-selector .mode-pill')];
      const tops = new Set(pills.map((p) => Math.round(p.getBoundingClientRect().top)));
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        overflowY: document.documentElement.scrollHeight > window.innerHeight,
        distinctRows: tops.size,
      };
    })()`);
    assert.equal(m.overflowX, false, 'Dual idle 320x568 horizontal overflow');
    assert.equal(m.overflowY, false, 'Dual idle 320x568 vertical overflow');
    assert.equal(m.distinctRows, 1, '5 mode pills must stay on 1 row at 320px');
    await assertMinTouchTargets(cdp, 'dual-idle@mobile320', ['.mode-pill']);
    await cdp.screenshot(screenshotsDir, '32_dual_idle_320.png');
    await setViewport(cdp, 430, 820, true);
    return m;
  })();

  // 2. Start Dual-Feature run -> dismiss first-run Dual-Feature Recall briefing -> sample light flash
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click();`);
  await dismissBriefingIfOpen(cdp, { waitForOpen: true, waitForMemorize: true });

  const duringSeqPicker = await cdp.eval(`({
    count: document.querySelectorAll('.feature-chip').length,
    allDisabled: [...document.querySelectorAll('.feature-chip')].every((b) => b.disabled),
  })`);
  assert.equal(duringSeqPicker.count, 4);
  assert.equal(duringSeqPicker.allDisabled, true, 'Feature chips must stay disabled during sequence playback');

  const lightLitCr = await sampleSettledDualLitTile(cdp, 'light', screenshotsDir, '33_dual_flash_light.png');
  const seq1 = await waitAndReadSequence(cdp, 3, { waitFor: 'Pick a feature', label: 'Dual Level 1' });
  const featSeq1 = await readRecordedFeatureSequence(cdp);
  assert.equal(featSeq1.length, 3, `Expected 3 recorded feature steps, got ${JSON.stringify(featSeq1)}`);
  assert.deepEqual(featSeq1.map((s) => s.id), seq1);
  assert.ok(
    new Set(featSeq1.map((s) => s.feature)).size >= 2,
    `Expected at least 2 distinct features in Level 1 sequence: ${JSON.stringify(featSeq1)}`
  );

  // 3. Verify feature picker across 5 viewports + light/dark contrast + keyboard shortcuts 1-4
  const inputViewports = {};
  for (const vp of [...RESPONSIVE_VIEWPORTS, PIXEL_10_VIEWPORT]) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const m = await cdp.eval(`(() => {
      const hud = document.querySelector('.hud-panel')?.getBoundingClientRect();
      const board = document.querySelector('.board-stage')?.getBoundingClientRect();
      const grid = document.querySelector('.grid-container')?.getBoundingClientRect();
      const chips = [...document.querySelectorAll('.feature-chip')].map((c) => {
        const r = c.getBoundingClientRect();
        return { top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), sw: c.scrollWidth, cw: c.clientWidth };
      });
      return {
        iw: window.innerWidth,
        ih: window.innerHeight,
        sw: document.documentElement.scrollWidth,
        sh: document.documentElement.scrollHeight,
        hudRight: hud?.right || 0,
        boardLeft: board?.left || 0,
        gridWidth: grid?.width || 0,
        gridHeight: grid?.height || 0,
        chips,
      };
    })()`);
    assert.ok(m.sw <= m.iw && m.sh <= m.ih, `dual-input@${vp.key} overflow: ${m.sw}x${m.sh} > ${m.iw}x${m.ih}`);
    assert.ok(m.gridWidth >= 200 && m.gridHeight >= 200, `dual-input@${vp.key}: grid collapsed to ${m.gridWidth}x${m.gridHeight}`);
    assert.equal(new Set(m.chips.map((c) => c.top)).size, 1, `dual-input@${vp.key}: feature chips wrapped rows`);
    assert.equal(m.chips.some((c) => c.sw > c.cw + 1), false, `dual-input@${vp.key}: feature chip horizontal overflow`);
    if (vp.key === 'landscape667') {
      assert.ok(m.boardLeft >= m.hudRight - 2, `dual-input@landscape667 not two-column: boardLeft=${m.boardLeft} hudRight=${m.hudRight}`);
      await cdp.screenshot(screenshotsDir, '34_dual_input_667x375.png');
    } else if (vp.key === 'mobile320') {
      await cdp.screenshot(screenshotsDir, '35_dual_input_320.png');
    }
    await assertMinTouchTargets(cdp, `dual-input@${vp.key}`, ['.feature-chip', '#replay-sequence-button']);
    await verifyInlineIcons(cdp, `dual-input@${vp.key}`, {
      minCount: 6,
      requiredSelectors: [
        '#feature-chip-circle app-icon[data-icon="shape-circle"] svg',
        '#feature-chip-diamond app-icon[data-icon="shape-diamond"] svg',
        '#feature-chip-triangle app-icon[data-icon="shape-triangle"] svg',
        '#feature-chip-star app-icon[data-icon="shape-star"] svg',
      ],
      iconFreeSelectors: ['.app-title', '.stats'],
    });
    inputViewports[vp.key] = `${m.sw}x${m.sh}`;
  }
  await setViewport(cdp, 430, 820, true);

  const lightPickerCr = await measureFeaturePickerContrast(cdp, 'light');
  await cdp.screenshot(screenshotsDir, '36_dual_input_light.png');

  // Switch to dark theme, verify picker contrast + Replay (R) dark flash contrast & identical sequence
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  const darkPickerCr = await measureFeaturePickerContrast(cdp, 'dark');
  await cdp.screenshot(screenshotsDir, '37_dual_input_dark.png');

  await clearAndTrigger(cdp, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));`);
  await waitForMessage(cdp, 'Replaying sequence...');
  const darkLitCr = await sampleSettledDualLitTile(cdp, 'dark', screenshotsDir, '38_dual_flash_dark.png');
  const replayedSeq1 = await waitAndReadSequence(cdp, 3, { waitFor: 'Pick a feature', label: 'Dual Level 1 Replay' });
  const replayedFeatSeq1 = await readRecordedFeatureSequence(cdp);
  assert.deepEqual(replayedSeq1, seq1, 'Replay must repeat identical target positions in Dual mode');
  assert.deepEqual(replayedFeatSeq1, featSeq1, 'Replay must repeat identical target features in Dual mode');

  // Switch back to light theme and test shortcuts 1-4 while clearing Level 1
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);

  for (let i = 0; i < featSeq1.length; i++) {
    const step = featSeq1[i];
    const key = String(FEATURE_IDS.indexOf(step.feature) + 1);
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }))`);
    let checked = 'false';
    for (let attempt = 0; attempt < 20; attempt++) {
      checked = await cdp.eval(`document.querySelector('#feature-chip-${step.feature}')?.getAttribute('aria-checked')`);
      if (checked === 'true') break;
      await sleep(25);
    }
    assert.equal(
      checked,
      'true',
      `Shortcut ${key} should activate #feature-chip-${step.feature}`
    );
    if (i === featSeq1.length - 1) {
      await clearAndTrigger(cdp, `document.querySelector('button[data-tile-id="${step.id}"]')?.click();`);
    } else {
      await cdp.eval(`document.querySelector('button[data-tile-id="${step.id}"]')?.click()`);
      await sleep(60);
      const stamped = await cdp.eval(`(() => {
        const tile = document.querySelector('button[data-tile-id="${step.id}"]');
        return {
          selected: tile?.classList.contains('selected-by-player') ?? false,
          feature: tile?.getAttribute('data-feature') || null,
          hasSvg: Boolean(tile?.querySelector('.tile-feature-symbol app-icon svg')),
        };
      })()`);
      assert.deepEqual(stamped, { selected: true, feature: step.feature, hasSvg: true });
    }
  }

  await waitForMessage(cdp, 'Round Cleared!');
  const roundBonus = await cdp.eval(
    `document.querySelector('.round-bonus-detail')?.textContent?.replace(/\\s+/g, ' ').trim() || ''`
  );
  assert.equal(roundBonus, '+9 pts');

  // 4. On Level 2, tap ALL target positions in order, but with a WRONG feature on the last tile -> must fail!
  const seq2 = await waitAndReadSequence(cdp, 4, { waitFor: 'Pick a feature', label: 'Dual Level 2' });
  const featSeq2 = await readRecordedFeatureSequence(cdp);
  await disconnectSequenceRecorder(cdp);
  assert.equal(featSeq2.length, 4);

  for (let i = 0; i < featSeq2.length; i++) {
    const step = featSeq2[i];
    const chosenFeature =
      i === featSeq2.length - 1
        ? FEATURE_IDS.find((f) => f !== step.feature)
        : step.feature;
    await cdp.eval(`document.querySelector('#feature-chip-${chosenFeature}')?.click()`);
    await sleep(30);
    await cdp.eval(`document.querySelector('button[data-tile-id="${step.id}"]')?.click()`);
    await sleep(30);
  }
  await sleep(250);

  const gameOverState = await cdp.eval(`({
    visible: Boolean(document.querySelector('app-game-over-dialog')),
    score: document.querySelector('app-game-over-dialog .final-score-value')?.textContent?.trim() || '',
  })`);
  assert.equal(gameOverState.visible, true, 'Wrong feature on right tile position must trigger Game Over');
  assert.equal(gameOverState.score, '9');
  await verifyModalAcrossViewports(cdp, 'app-game-over-dialog', screenshotsDir, '39_dual_gameover');

  await cdp.eval(
    `[...document.querySelectorAll('app-game-over-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(250);

  const expectedMismatchFeature = featSeq2[featSeq2.length - 1].feature;
  const reviewProbe = await cdp.eval(`(() => {
    const toBox = (r) => r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null;
    const hitTiles = [...document.querySelectorAll('button.tile.correct-clicked')];
    const missed = document.querySelectorAll('button.tile.correct-not-clicked').length;
    const wrongBtn = document.querySelector('button.tile.incorrect-clicked');
    const orderEl = wrongBtn?.querySelector('.tile-order');
    const missSvg = wrongBtn?.querySelector('.tile-badge-miss app-icon[data-icon="x"] svg');
    const featBadge = wrongBtn?.querySelector('.tile-badge-feature');
    const featSvg = featBadge?.querySelector('app-icon svg');
    return {
      hits: hitTiles.length,
      hitsClean: hitTiles.every((el) =>
        el.getAttribute('data-feature') === null &&
        Boolean(el.querySelector('.tile-order')) &&
        Boolean(el.querySelector('.tile-badge-hit app-icon[data-icon="check"] svg')) &&
        !el.querySelector('.tile-badge-feature')
      ),
      missed,
      wrongCount: document.querySelectorAll('button.tile.incorrect-clicked').length,
      hasMismatchClass: wrongBtn?.classList.contains('feature-mismatch') ?? false,
      wrongDataFeature: wrongBtn?.getAttribute('data-feature') ?? null,
      wrongOrderText: orderEl?.textContent?.trim() || '',
      wrongFeatureIcon: wrongBtn?.querySelector('.tile-badge-feature app-icon')?.getAttribute('data-icon') || '',
      wrongAriaLabel: wrongBtn?.getAttribute('aria-label') || '',
      wrongBox: toBox(wrongBtn?.getBoundingClientRect()),
      orderBox: toBox(orderEl?.getBoundingClientRect()),
      missBox: toBox(missSvg?.getBoundingClientRect()),
      featBox: toBox(featSvg?.getBoundingClientRect()),
    };
  })()`);
  assert.equal(reviewProbe.hits, 3);
  assert.equal(reviewProbe.hitsClean, true, 'Hit tiles must keep data-feature cleared, order + check, and no feature badge');
  assert.equal(reviewProbe.missed, 0);
  assert.equal(reviewProbe.wrongCount, 1);
  assert.equal(reviewProbe.hasMismatchClass, true, 'Feature-mismatch review tile must have .feature-mismatch class');
  assert.equal(reviewProbe.wrongDataFeature, null, 'Feature-mismatch review tile must clear data-feature');
  assert.equal(reviewProbe.wrongOrderText, '4', 'Feature-mismatch review tile must show sequenceOrder');
  assert.equal(reviewProbe.wrongFeatureIcon, `shape-${expectedMismatchFeature}`);
  assert.match(reviewProbe.wrongAriaLabel, /wrong feature: selected .+, expected .+, sequence step 4/i);
  for (const [name, box] of [['order', reviewProbe.orderBox], ['miss', reviewProbe.missBox], ['feature', reviewProbe.featBox]]) {
    assert.ok(box && box.width > 0 && box.height > 0, `Mismatch ${name} cue must have non-zero box`);
    assert.ok(
      box.left >= reviewProbe.wrongBox.left - 0.5 &&
        box.right <= reviewProbe.wrongBox.right + 0.5 &&
        box.top >= reviewProbe.wrongBox.top - 0.5 &&
        box.bottom <= reviewProbe.wrongBox.bottom + 0.5,
      `Mismatch ${name} cue escaped tile bounds: ${JSON.stringify(box)} vs ${JSON.stringify(reviewProbe.wrongBox)}`
    );
  }
  assert.equal(rectsOverlap(reviewProbe.missBox, reviewProbe.featBox), false, 'Mismatch x and feature icon must not overlap');
  assert.equal(rectsOverlap(reviewProbe.missBox, reviewProbe.orderBox), false, 'Mismatch x and order must not overlap');
  assert.equal(rectsOverlap(reviewProbe.featBox, reviewProbe.orderBox), false, 'Mismatch feature icon and order must not overlap');
  await cdp.screenshot(screenshotsDir, '40_dual_gameover_review.png');
  const mismatchContrast = await verifyMismatchContrastThemes(cdp, screenshotsDir);

  // 5. Verify mnemonic:stats:v6 records dual-feature and Stats > Dual renders cleanly, then reset
  const storedV6 = await cdp.eval(`JSON.parse(localStorage.getItem('mnemonic:stats:v6') || '{}')`);
  assert.equal(storedV6.byMode?.['dual-feature']?.gamesPlayed, 1);
  assert.equal(storedV6.byMode?.['dual-feature']?.bestScore, 9);
  assert.equal(storedV6.byMode?.['dual-feature']?.maxMemorySpan, 3);

  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);
  const statsDualProbe = await cdp.eval(`({
    activeTab: document.querySelector('.stats-mode-tab.active')?.textContent?.trim() || '',
    text: document.querySelector('app-stats-dialog')?.innerText?.replace(/\\s+/g, ' ').trim() || '',
  })`);
  assert.equal(statsDualProbe.activeTab, 'Dual');
  assert.match(statsDualProbe.text, /BEST SCORE 9/i);
  assert.match(statsDualProbe.text, /MAX SPAN 3/i);
  await cdp.screenshot(screenshotsDir, '41_dual_stats_light.png');

  await cdp.eval(`document.querySelector('#reset-stats-button')?.click()`);
  await sleep(100);
  await cdp.eval(`document.querySelector('#confirm-reset-stats')?.click()`);
  await sleep(100);
  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(200);

  // 6. Verify reduced motion zeros .feature-chip transitions
  try {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await cdp.eval(`document.querySelector('#start-primary-button')?.click()`);
    await sleep(150);
    const reducedChipDur = await cdp.eval(
      `getComputedStyle(document.querySelector('#feature-chip-circle')).transitionDuration`
    );
    assert.equal(reducedChipDur, '0s');
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  }

  // 7. Verify wrong-tile miss distinction and 3x3 through 8x8 Dual-Feature fit across viewports
  const gridAndWrongChecks = await verifyDualGridSizesAndWrongTile(cdp);

  return {
    idle320,
    lightLitCr,
    darkLitCr,
    lightPickerCr,
    darkPickerCr,
    inputViewports,
    mismatchContrast,
    gridAndWrongChecks,
    replayVerified: true,
    wrongFeatureGameOverVerified: true,
    statsVerified: true,
    reducedMotionVerified: true,
  };
}
