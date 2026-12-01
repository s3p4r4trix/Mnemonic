import assert from 'node:assert/strict';
import { setViewport, sleep, waitForMessage } from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import { RESPONSIVE_VIEWPORTS, assertMinTouchTargets } from './responsive.mjs';
import { contrastRatio } from './theme.mjs';

const REPLAY_VIEWPORTS = [
  ...RESPONSIVE_VIEWPORTS,
  { key: 'mobile390', width: 390, height: 664, mobile: true },
];

async function dismissBriefingIfOpen(cdp) {
  await sleep(120);
  if (await cdp.eval(`Boolean(document.querySelector('#briefing-start-button'))`)) {
    await cdp.eval(`(() => {
      const cb = document.querySelector('#briefing-dont-show');
      if (cb && !cb.checked) cb.click();
      document.querySelector('#briefing-start-button')?.click();
    })()`);
    for (let i = 0; i < 20; i++) {
      if (await cdp.eval(`!document.querySelector('app-mode-briefing-dialog')`)) break;
      await sleep(50);
    }
  }
  await waitForMessage(cdp, 'Memorize');
}

async function measureButtonContrast(cdp, selector) {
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
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    return {
      fg: getComputedStyle(el).color,
      bg: effectiveBg(el),
    };
  })()`);
  assert.ok(probe, `Missing element for contrast check: ${selector}`);
  return contrastRatio(probe.fg, probe.bg);
}

async function verifyActiveReplayLayout(cdp, theme, screenshotsDir) {
  const results = {};
  for (const vp of REPLAY_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    await sleep(60);
    const m = await cdp.eval(`(() => {
      const tileRect = document.querySelector('button.tile')?.getBoundingClientRect();
      const hudRect = document.querySelector('.hud-panel')?.getBoundingClientRect();
      const boardRect = document.querySelector('.board-stage')?.getBoundingClientRect();
      const replayRect = document.querySelector('#replay-sequence-button')?.getBoundingClientRect();
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        tileW: tileRect?.width || 0,
        tileH: tileRect?.height || 0,
        hudRight: hudRect?.right || 0,
        boardLeft: boardRect?.left || 0,
        replayTop: replayRect?.top || 0,
        replayBottom: replayRect?.bottom || 0,
      };
    })()`);
    assert.ok(
      m.scrollWidth <= m.innerWidth,
      `replay-${theme}@${vp.key} horizontal overflow: ${m.scrollWidth} > ${m.innerWidth}`
    );
    assert.ok(
      m.scrollHeight <= m.innerHeight,
      `replay-${theme}@${vp.key} vertical overflow: ${m.scrollHeight} > ${m.innerHeight}`
    );
    assert.ok(
      Math.abs(m.tileW - m.tileH) <= 1,
      `replay-${theme}@${vp.key} tile not square: ${m.tileW}x${m.tileH}`
    );
    assert.ok(
      m.replayBottom <= m.innerHeight + 0.5,
      `replay-${theme}@${vp.key} button clipped: bottom=${m.replayBottom} ih=${m.innerHeight}`
    );
    if (vp.key === 'landscape667') {
      assert.ok(
        m.boardLeft >= m.hudRight - 2,
        `replay-${theme} 667x375 not two-column: boardLeft=${m.boardLeft} hudRight=${m.hudRight}`
      );
      assert.ok(m.tileW >= 70, `replay-${theme} 667x375 tile too small: ${m.tileW}px`);
    }

    await assertMinTouchTargets(cdp, `replay-${theme}@${vp.key}`, ['#replay-sequence-button']);
    await assertButtonsNoWrapOrOverflow(cdp, `replay-${theme}@${vp.key}`, '#replay-sequence-button');
    await verifyInlineIcons(cdp, `replay-${theme}@${vp.key}`, {
      minCount: 4,
      requiredSelectors: ['#replay-sequence-button app-icon[data-icon="retry"] svg'],
      iconFreeSelectors: ['.app-title', '.stats', 'button.tile'],
    });

    await cdp.screenshot(screenshotsDir, `22_replay_${theme}_${vp.key}.png`);
    results[vp.key] = {
      scroll: `${m.scrollWidth}x${m.scrollHeight}`,
      tilePx: Math.round(m.tileW),
    };
  }
  await setViewport(cdp, 430, 820, true);
  return results;
}

/**
 * Verifies the ranked 1x Replay Sequence lifeline, R shortcut, Game Over readout, Stats tag, and mode exclusions.
 */
export async function verifyReplayLifeline(cdp, screenshotsDir) {
  await cdp.eval(`window.__beforeReplayInit = true`);
  await cdp.send('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 40; i++) {
    try {
      const ready = await cdp.eval(
        `!window.__beforeReplayInit && Boolean(document.querySelector('#start-primary-button'))`
      );
      if (ready) break;
    } catch {
      // Ignore transient navigation errors
    }
    await sleep(150);
  }

  // Ensure light theme, Classic mode, Practice OFF, Speed preset (450 ms)
  const isDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  if (isDark) {
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
  }
  const practiceChecked = await cdp.eval(
    `document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked')`
  );
  if (practiceChecked === 'true') {
    await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
    await sleep(100);
  }
  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:first-child')?.click()`);
  await cdp.eval(`document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.click()`);
  await sleep(100);

  // 1. Verify ranked mode briefings document 1x Replay and shortcut R
  await cdp.eval(`document.querySelector('#rules-guide-button')?.click()`);
  await sleep(200);
  for (const tabId of ['classic', 'reverse', 'strict', 'spatial-flash']) {
    await cdp.eval(`document.querySelector('#guide-tab-${tabId}')?.click()`);
    await sleep(80);
    const guideText = await cdp.eval(
      `document.querySelector('app-mode-briefing-dialog')?.innerText || ''`
    );
    assert.match(guideText, /1x Replay/i, `Briefing for ${tabId} must mention 1x Replay`);
    assert.match(guideText, /press R/i, `Briefing for ${tabId} must mention shortcut R`);
  }
  await cdp.eval(`document.querySelector('#briefing-close-button')?.click()`);
  await sleep(200);

  // 2. Start Classic ranked run and verify Replay button during sequence playback and input
  await cdp.eval(`
    window.__recordedSeq = [];
    window.__replaySeqObs?.disconnect();
    window.__replaySeqObs = new MutationObserver(() => {
      const lit = [...document.querySelectorAll('button.tile.lit')].map(b => Number(b.dataset.tileId));
      if (lit.length === 1 && window.__recordedSeq[window.__recordedSeq.length - 1] !== lit[0]) {
        window.__recordedSeq.push(lit[0]);
      }
    });
    window.__replaySeqObs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    document.querySelector('#start-primary-button')?.click();
  `);
  await dismissBriefingIfOpen(cdp);

  const duringSequence = await cdp.eval(`(() => {
    const btn = document.querySelector('#replay-sequence-button');
    return {
      exists: Boolean(btn),
      disabled: btn?.disabled ?? false,
      text: btn?.innerText?.replace(/\\s+/g, ' ').trim() || '',
      shortcuts: btn?.getAttribute('aria-keyshortcuts'),
      hasIcon: Boolean(btn?.querySelector('app-icon[data-icon="retry"] svg')),
    };
  })()`);
  assert.equal(duringSequence.exists, true);
  assert.equal(duringSequence.disabled, true);
  assert.equal(duringSequence.text, 'Replay (1)');
  assert.equal(duringSequence.shortcuts, null);
  assert.equal(duringSequence.hasIcon, true);

  await waitForMessage(cdp, 'Your turn');
  const seq1 = await cdp.eval(`window.__recordedSeq`);
  assert.equal(seq1.length, 3, `Expected 3 tiles on Level 1, got ${JSON.stringify(seq1)}`);

  const enabledBtn = await cdp.eval(`(() => {
    const btn = document.querySelector('#replay-sequence-button');
    return {
      disabled: btn?.disabled ?? true,
      text: btn?.innerText?.replace(/\\s+/g, ' ').trim() || '',
      shortcuts: btn?.getAttribute('aria-keyshortcuts'),
      ariaLabel: btn?.getAttribute('aria-label') || '',
    };
  })()`);
  assert.equal(enabledBtn.disabled, false);
  assert.equal(enabledBtn.text, 'Replay (1)');
  assert.equal(enabledBtn.shortcuts, 'r');
  assert.match(enabledBtn.ariaLabel, /shortcut R/i);

  // Light & dark contrast + 4-viewport checks while Replay is enabled
  const lightReplayCr = await measureButtonContrast(cdp, '#replay-sequence-button');
  assert.ok(lightReplayCr >= 4.5, `Light #replay-sequence-button contrast ${lightReplayCr}:1 < 4.5:1`);
  const lightViewports = await verifyActiveReplayLayout(cdp, 'light', screenshotsDir);

  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  const darkReplayCr = await measureButtonContrast(cdp, '#replay-sequence-button');
  assert.ok(darkReplayCr >= 4.5, `Dark #replay-sequence-button contrast ${darkReplayCr}:1 < 4.5:1`);
  const darkViewports = await verifyActiveReplayLayout(cdp, 'dark', screenshotsDir);

  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);

  // 3. First-tap lock on Level 1, then complete Level 1 -> Streak 1
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[0]}"]')?.click()`);
  await sleep(50);
  const afterFirstTap = await cdp.eval(`({
    disabled: document.querySelector('#replay-sequence-button')?.disabled ?? false,
    shortcuts: document.querySelector('#replay-sequence-button')?.getAttribute('aria-keyshortcuts'),
  })`);
  assert.equal(afterFirstTap.disabled, true, 'First tile tap must disable Replay');
  assert.equal(afterFirstTap.shortcuts, null);

  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[1]}"]')?.click()`);
  await cdp.eval(`window.__recordedSeq = [];`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[2]}"]')?.click()`);
  await sleep(120);
  const streakLevel1 = await cdp.eval(
    `document.querySelector('.streak-badge')?.textContent?.replace(/\\s+/g, ' ').trim() || ''`
  );
  assert.equal(streakLevel1, 'Streak 1');

  // 4. Level 2: Replay re-enables; Ctrl+R is ignored; plain R triggers replay of identical seq2 and resets streak
  await waitForMessage(cdp, 'Your turn');
  const seq2 = await cdp.eval(`window.__recordedSeq`);
  assert.equal(seq2.length, 4, `Expected 4 tiles on Level 2, got ${JSON.stringify(seq2)}`);
  assert.equal(
    await cdp.eval(`document.querySelector('#replay-sequence-button')?.disabled`),
    false,
    'Replay must re-enable on Level 2 when unused on Level 1'
  );

  await cdp.eval(`
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
  `);
  await sleep(60);
  assert.equal(
    await cdp.eval(`document.querySelector('#replay-sequence-button')?.disabled`),
    false,
    'Ctrl+R must not trigger sequence replay'
  );

  await cdp.eval(`
    window.__recordedSeq = [];
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
  `);
  await sleep(80);
  const duringReplay = await cdp.eval(`({
    message: document.querySelector('.message')?.textContent?.trim() || '',
    hasStreak: Boolean(document.querySelector('.streak-badge')),
    btnText: document.querySelector('#replay-sequence-button')?.innerText?.replace(/\\s+/g, ' ').trim() || '',
    btnDisabled: document.querySelector('#replay-sequence-button')?.disabled ?? false,
  })`);
  assert.equal(duringReplay.message, 'Replaying sequence...');
  assert.equal(duringReplay.hasStreak, false, 'Replay must reset active streak badge');
  assert.equal(duringReplay.btnText, 'Replay Used');
  assert.equal(duringReplay.btnDisabled, true);

  await waitForMessage(cdp, 'Your turn');
  const replayedSeq2 = await cdp.eval(`window.__recordedSeq`);
  assert.deepEqual(replayedSeq2, seq2, 'Replayed sequence must match original Level 2 sequence identically');

  // Clear Level 2 -> awards 1x (6 + 8 = 14) and restarts streak at 1
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[1]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[2]}"]')?.click()`);
  await cdp.eval(`window.__recordedSeq = [];`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[3]}"]')?.click()`);

  await waitForMessage(cdp, 'Your turn');
  const seq3 = await cdp.eval(`window.__recordedSeq`);
  assert.equal(seq3.length, 5);
  const hudLevel3 = await cdp.eval(
    `document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim() || ''`
  );
  assert.match(hudLevel3, /LEVEL 3.*SCORE 14/i);
  assert.equal(
    await cdp.eval(`document.querySelector('#replay-sequence-button')?.disabled`),
    true,
    'Replay must stay disabled on Level 3 once used'
  );

  // 5. Fail Level 3 -> Game Over dialog shows Replay lifeline: Used, v4 storage records usedReplay: true
  const wrong3 = await cdp.eval(`
    [...document.querySelectorAll('button[data-tile-id]')]
      .map(b => Number(b.dataset.tileId))
      .filter(id => !${JSON.stringify(seq3)}.includes(id))
      .slice(0, 3)
  `);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq3[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq3[1]}"]')?.click()`);
  for (const w of wrong3) {
    await cdp.eval(`document.querySelector('button[data-tile-id="${w}"]')?.click()`);
  }
  await sleep(250);

  const gameOverReplayText = await cdp.eval(
    `document.querySelector('#game-over-replay-status')?.textContent?.trim() || ''`
  );
  assert.equal(gameOverReplayText, 'Replay lifeline: Used');

  const storedV4 = await cdp.eval(`JSON.parse(localStorage.getItem('mnemonic:stats:v4') || '{}')`);
  assert.equal(storedV4.version, 4);
  assert.equal(storedV4.byMode?.classic?.recentRuns?.[0]?.usedReplay, true);

  await cdp.eval(
    `[...document.querySelectorAll('app-game-over-dialog button')].find(b => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(250);

  // 6. Verify StatsDialog R tag, icon-free table, 4-viewport layout, and light/dark contrast
  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);

  const statsTagProbe = await cdp.eval(`(() => {
    const tag = document.querySelector('.runs-table .replay-tag');
    const sr = document.querySelector('.runs-table .run-score .sr-only');
    return {
      tagText: tag?.textContent?.trim() || '',
      ariaHidden: tag?.getAttribute('aria-hidden'),
      srText: sr?.textContent?.trim() || '',
      svgCount: document.querySelectorAll('.runs-table svg').length,
    };
  })()`);
  assert.equal(statsTagProbe.tagText, 'R');
  assert.equal(statsTagProbe.ariaHidden, 'true');
  assert.equal(statsTagProbe.srText, '(replay used)');
  assert.equal(statsTagProbe.svgCount, 0);

  const lightTagCr = await measureButtonContrast(cdp, '.runs-table .replay-tag');
  assert.ok(lightTagCr >= 4.5, `Light .replay-tag contrast ${lightTagCr}:1 < 4.5:1`);

  for (const vp of REPLAY_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    await sleep(60);
    const statsLayout = await cdp.eval(`(() => {
      const content = document.querySelector('app-stats-dialog .mat-mdc-dialog-content');
      return {
        docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
        contentOverflowX: content ? content.scrollWidth > content.clientWidth + 1 : true,
      };
    })()`);
    assert.equal(statsLayout.docOverflowX, false, `Stats replay tag docOverflowX at ${vp.key}`);
    assert.equal(statsLayout.contentOverflowX, false, `Stats replay tag contentOverflowX at ${vp.key}`);
  }
  await setViewport(cdp, 430, 820, true);
  await cdp.screenshot(screenshotsDir, '23_stats_replay_tag_light.png');

  // Verify dark contrast on .replay-tag
  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find(b => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(200);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);
  const darkTagCr = await measureButtonContrast(cdp, '.runs-table .replay-tag');
  assert.ok(darkTagCr >= 4.5, `Dark .replay-tag contrast ${darkTagCr}:1 < 4.5:1`);
  await cdp.screenshot(screenshotsDir, '24_stats_replay_tag_dark.png');

  // Clean up Classic v4 stats and return to light mode
  await cdp.eval(`document.querySelector('#reset-stats-button')?.click()`);
  await sleep(120);
  await cdp.eval(`document.querySelector('#confirm-reset-stats')?.click()`);
  await sleep(120);
  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find(b => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(200);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);

  await cdp.eval(`
    window.__replaySeqObs?.disconnect();
  `);

  // 7. Verify exclusions (Retry Level, Daily, Practice, Span Test), direct button click, and reduced motion
  await cdp.eval(
    `[...document.querySelectorAll('.game-actions button')].find(b => b.textContent.trim() === 'Retry Level')?.click()`
  );
  await waitForMessage(cdp, 'Memorize');
  const retryState = await cdp.eval(`({
    badge: document.querySelector('.unranked-badge')?.textContent?.trim() || '',
    hasReplay: Boolean(document.querySelector('#replay-sequence-button')),
  })`);
  assert.equal(retryState.badge, 'Unranked Retry');
  assert.equal(retryState.hasReplay, false, 'Unranked Retry Level must hide #replay-sequence-button');

  // Reload to idle to verify Daily, Practice, and Span Test hide #replay-sequence-button, plus direct click & reduced motion
  await cdp.eval(`window.__beforeReplayExclusions = true`);
  await cdp.send('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 40; i++) {
    try {
      const ready = await cdp.eval(
        `!window.__beforeReplayExclusions && Boolean(document.querySelector('#start-primary-button'))`
      );
      if (ready) break;
    } catch {
      // Ignore transient navigation errors
    }
    await sleep(150);
  }

  await cdp.eval(`document.querySelector('#daily-challenge-button')?.click()`);
  await dismissBriefingIfOpen(cdp);
  const dailyState = await cdp.eval(`({
    hasDailyBadge: Boolean(document.querySelector('.daily-badge')),
    hasReplay: Boolean(document.querySelector('#replay-sequence-button')),
  })`);
  assert.equal(dailyState.hasDailyBadge, true);
  assert.equal(dailyState.hasReplay, false, 'Daily Challenge must hide #replay-sequence-button');

  // Reload to test Practice and Span Test
  await cdp.eval(`window.__beforePracticeCheck = true`);
  await cdp.send('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 40; i++) {
    try {
      const ready = await cdp.eval(
        `!window.__beforePracticeCheck && Boolean(document.querySelector('#practice-toggle-button'))`
      );
      if (ready) break;
    } catch {
      // Ignore transient navigation errors
    }
    await sleep(150);
  }

  await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
  await sleep(80);
  await cdp.eval(`document.querySelector('#start-primary-button')?.click()`);
  await dismissBriefingIfOpen(cdp);
  const practiceState = await cdp.eval(`({
    hasEndPractice: Boolean(document.querySelector('#end-practice-button')),
    hasReplay: Boolean(document.querySelector('#replay-sequence-button')),
  })`);
  assert.equal(practiceState.hasEndPractice, true);
  assert.equal(practiceState.hasReplay, false, 'Practice must hide #replay-sequence-button');
  await cdp.eval(`document.querySelector('#end-practice-button')?.click()`);
  for (let i = 0; i < 20; i++) {
    if (await cdp.eval(`Boolean(document.querySelector('#practice-toggle-button'))`)) break;
    await sleep(50);
  }
  await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
  await sleep(80);

  await cdp.eval(`document.querySelector('#span-test-button')?.click()`);
  await dismissBriefingIfOpen(cdp);
  const spanState = await cdp.eval(`({
    hasEndSpan: Boolean(document.querySelector('#end-span-test-button')),
    hasReplay: Boolean(document.querySelector('#replay-sequence-button')),
  })`);
  assert.equal(spanState.hasEndSpan, true);
  assert.equal(spanState.hasReplay, false, 'Span Test must hide #replay-sequence-button');
  await cdp.eval(`document.querySelector('#end-span-test-button')?.click()`);
  for (let i = 0; i < 20; i++) {
    if (await cdp.eval(`Boolean(document.querySelector('#start-primary-button'))`)) break;
    await sleep(50);
  }

  // Start ranked game, wait for input, click #replay-sequence-button directly, and verify reduced motion
  await cdp.eval(`document.querySelector('#start-primary-button')?.click()`);
  await dismissBriefingIfOpen(cdp);
  await waitForMessage(cdp, 'Your turn');
  await cdp.eval(`document.querySelector('#replay-sequence-button')?.click()`);
  await sleep(60);
  const clickReplayState = await cdp.eval(`({
    message: document.querySelector('.message')?.textContent?.trim() || '',
    btnText: document.querySelector('#replay-sequence-button')?.innerText?.replace(/\\s+/g, ' ').trim() || '',
    btnDisabled: document.querySelector('#replay-sequence-button')?.disabled ?? false,
  })`);
  assert.equal(clickReplayState.message, 'Replaying sequence...');
  assert.equal(clickReplayState.btnText, 'Replay Used');
  assert.equal(clickReplayState.btnDisabled, true);

  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await sleep(80);
  const reducedProbe = await cdp.eval(`(() => {
    const s = getComputedStyle(document.documentElement);
    const btn = document.querySelector('#replay-sequence-button');
    const msgSpan = document.querySelector('.message > span');
    return {
      quick: s.getPropertyValue('--motion-dur-quick').trim(),
      fast: s.getPropertyValue('--motion-dur-fast').trim(),
      emphasis: s.getPropertyValue('--motion-dur-emphasis').trim(),
      btnDur: btn ? getComputedStyle(btn).transitionDuration : null,
      msgAnim: msgSpan ? getComputedStyle(msgSpan).animationName : null,
    };
  })()`);
  assert.deepEqual(reducedProbe, {
    quick: '0ms',
    fast: '0ms',
    emphasis: '0ms',
    btnDur: '0s',
    msgAnim: 'none',
  });
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  await setViewport(cdp, 430, 820, true);

  return {
    lightReplayCr,
    darkReplayCr,
    lightTagCr,
    darkTagCr,
    lightViewports,
    darkViewports,
  };
}
