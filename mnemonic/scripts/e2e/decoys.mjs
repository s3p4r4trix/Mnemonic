import assert from 'node:assert/strict';
import {
  clearAndTrigger,
  disconnectSequenceRecorder,
  dismissBriefingIfOpen,
  installSequenceRecorder,
  readRecordedDecoys,
  reloadAndWait,
  setViewport,
  sleep,
  triggerAndCaptureSequence,
  waitAndReadSequence,
  waitForMessage,
} from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import {
  RESPONSIVE_VIEWPORTS,
  assertMinTouchTargets,
  verifyModalAcrossViewports,
} from './responsive.mjs';
import { contrastRatio, measureContrastProbes, measureElementContrast } from './theme.mjs';

async function sampleSettledDecoyTile(cdp, themeLabel, screenshotsDir, shotName) {
  let sawDecoy = false;
  for (let i = 0; i < 60; i++) {
    if (await cdp.eval(`Boolean(document.querySelector('button.tile.decoy'))`)) {
      sawDecoy = true;
      break;
    }
    await sleep(25);
  }
  assert.ok(sawDecoy, `${themeLabel}: timed out waiting for button.tile.decoy during retention`);

  await sleep(170);

  const probe = await cdp.eval(`(() => {
    const decoy = document.querySelector('button.tile.decoy');
    const idle = document.querySelector('button.tile:not(.decoy):not(.lit):not(.selected-by-player)');
    if (!decoy || !idle) return null;
    const decoyCs = getComputedStyle(decoy);
    const idleCs = getComputedStyle(idle);
    const svg = decoy.querySelector('.tile-badge-decoy app-icon[data-icon="zap"] svg');
    const svgRect = svg?.getBoundingClientRect();
    const decoyId = Number(decoy.dataset.tileId);
    return {
      decoyId,
      decoyBg: decoyCs.backgroundColor,
      decoyColor: decoyCs.color,
      idleBg: idleCs.backgroundColor,
      borderStyle: decoyCs.borderTopStyle,
      ariaDisabled: decoy.getAttribute('aria-disabled'),
      ariaLabel: decoy.getAttribute('aria-label') || '',
      hasZapSvg: Boolean(svg && svgRect && svgRect.width > 0 && svgRect.height > 0),
      replayDisabled: document.querySelector('#replay-sequence-button')?.disabled ?? null,
    };
  })()`);

  assert.ok(probe, `${themeLabel}: decoy tile turned off before probe completed`);
  assert.equal(probe.borderStyle, 'dashed', `${themeLabel}: decoy tile border must be dashed`);
  assert.equal(probe.ariaDisabled, 'true', `${themeLabel}: decoy tile must be aria-disabled during retention`);
  assert.match(probe.ariaLabel, /, decoy$/);
  assert.equal(probe.hasZapSvg, true, `${themeLabel}: decoy tile must show zap inline SVG`);
  assert.equal(probe.replayDisabled, true, `${themeLabel}: Replay button must stay disabled during retention`);

  const bgVsIdleCr = contrastRatio(probe.decoyBg, probe.idleBg);
  const textVsBgCr = contrastRatio(probe.decoyColor, probe.decoyBg);
  assert.ok(bgVsIdleCr >= 3.0, `${themeLabel} decoy vs idle contrast was ${bgVsIdleCr}:1 (< 3.0:1)`);
  assert.ok(textVsBgCr >= 4.5, `${themeLabel} decoy icon/text contrast was ${textVsBgCr}:1 (< 4.5:1)`);

  await cdp.screenshot(screenshotsDir, shotName);

  // Verify tile clicks and R shortcut are ignored asynchronously during retention
  await cdp.eval(`(() => {
    document.querySelector('button.tile.decoy')?.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
  })()`);
  await sleep(50);
  const afterIgnoredInputs = await cdp.eval(`({
    hudText: document.querySelector('.stats')?.innerText?.replace(/\\s+/g, ' ').trim() || '',
    message: document.querySelector('.message')?.textContent?.trim() || '',
  })`);
  assert.match(afterIgnoredInputs.hudText, /TILES 0 \/ 3/i, `${themeLabel}: click during retention must be ignored`);
  assert.notEqual(
    afterIgnoredInputs.message,
    'Replaying sequence...',
    `${themeLabel}: R shortcut during retention must not trigger replay`
  );
  return { bgVsIdleCr, textVsBgCr };
}

/**
 * Verifies Phase 4 Interference and retention delay (Decoys switch, retention hold, decoy visual/audio cue,
 * +25% ranked scoring, 1x Replay repeating decoys, Game Over + Stats v5 D tag, exclusions, and reduced motion).
 */
export async function verifyDecoysRetention(cdp, screenshotsDir) {
  await reloadAndWait(cdp, '#decoys-toggle-button');

  const isDarkInit = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  if (isDarkInit) {
    await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
    await sleep(350);
  }
  const practiceCheckedInit = await cdp.eval(
    `document.querySelector('#practice-toggle-button')?.getAttribute('aria-checked')`
  );
  if (practiceCheckedInit === 'true') {
    await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
    await sleep(100);
  }
  // Ensure Classic mode + Normal speed (500 ms decoy flash window for reliable live probing)
  await cdp.eval(`document.querySelector('.mode-selector .mode-pill:first-child')?.click()`);
  await cdp.eval(`document.querySelector('[aria-label="Speed preset"] button:nth-child(2)')?.click()`);
  await sleep(100);

  // 1. Toggle Decoys ON, verify ARIA + slide-toggle track/thumb + zap icon + active contrast + persistence + 4-viewport layout with Practice open
  const initialDecoysState = await cdp.eval(`(() => {
    const decoysBtn = document.querySelector('#decoys-toggle-button');
    const practiceBtn = document.querySelector('#practice-toggle-button');
    const decoysTrack = decoysBtn?.querySelector('.switch-track');
    const decoysThumb = decoysBtn?.querySelector('.switch-thumb');
    const practiceTrack = practiceBtn?.querySelector('.switch-track');
    const practiceThumb = practiceBtn?.querySelector('.switch-thumb');
    return {
      role: decoysBtn?.getAttribute('role'),
      checked: decoysBtn?.getAttribute('aria-checked'),
      hasZap: Boolean(decoysBtn?.querySelector('app-icon[data-icon="zap"] svg')),
      decoysTrackAriaHidden: decoysTrack?.getAttribute('aria-hidden'),
      practiceTrackAriaHidden: practiceTrack?.getAttribute('aria-hidden'),
      spanTestTracks: document.querySelectorAll('#span-test-button .switch-track').length,
      guideTracks: document.querySelectorAll('#rules-guide-button .switch-track').length,
      decoysThumbOffset: decoysThumb && decoysTrack
        ? decoysThumb.getBoundingClientRect().left - decoysTrack.getBoundingClientRect().left
        : null,
      practiceThumbOffset: practiceThumb && practiceTrack
        ? practiceThumb.getBoundingClientRect().left - practiceTrack.getBoundingClientRect().left
        : null,
    };
  })()`);
  assert.equal(initialDecoysState.role, 'switch');
  assert.equal(initialDecoysState.checked, 'false');
  assert.equal(initialDecoysState.hasZap, true);
  assert.equal(initialDecoysState.decoysTrackAriaHidden, 'true');
  assert.equal(initialDecoysState.practiceTrackAriaHidden, 'true');
  assert.equal(initialDecoysState.spanTestTracks, 0);
  assert.equal(initialDecoysState.guideTracks, 0);
  assert.ok(
    initialDecoysState.decoysThumbOffset !== null && initialDecoysState.practiceThumbOffset !== null,
    'Expected visible .switch-thumb on Practice and Decoys switches'
  );

  await cdp.eval(`document.querySelector('#decoys-toggle-button')?.click()`);
  await sleep(220);
  assert.equal(
    await cdp.eval(`document.querySelector('#decoys-toggle-button')?.getAttribute('aria-checked')`),
    'true'
  );
  assert.equal(await cdp.eval(`localStorage.getItem('mnemonic:decoys')`), 'true');
  const activeDecoysThumbOffset = await cdp.eval(`(() => {
    const track = document.querySelector('#decoys-toggle-button .switch-track');
    const thumb = document.querySelector('#decoys-toggle-button .switch-thumb');
    return thumb && track ? thumb.getBoundingClientRect().left - track.getBoundingClientRect().left : null;
  })()`);
  assert.ok(
    activeDecoysThumbOffset > initialDecoysState.decoysThumbOffset + 6,
    `Expected Decoys switch thumb to slide right when ON: ${initialDecoysState.decoysThumbOffset} -> ${activeDecoysThumbOffset}`
  );

  const lightToggleCr = await measureElementContrast(cdp, '#decoys-toggle-button', {
    minRatio: 4.5,
    label: 'Light active #decoys-toggle-button',
  });
  const lightSwitchTrackCr = await measureContrastProbes(cdp, [
    {
      key: 'trackVsButton',
      selector: '#decoys-toggle-button .switch-track',
      colorProp: 'backgroundColor',
      bgSelector: '#decoys-toggle-button',
      minRatio: 3.0,
      label: 'Light active .switch-track vs button',
    },
    {
      key: 'thumbVsTrack',
      selector: '#decoys-toggle-button .switch-thumb',
      colorProp: 'backgroundColor',
      bgSelector: '.switch-track',
      minRatio: 3.0,
      label: 'Light active .switch-thumb vs track',
    },
  ]);

  await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
  await sleep(220);
  const activePracticeThumbOffset = await cdp.eval(`(() => {
    const track = document.querySelector('#practice-toggle-button .switch-track');
    const thumb = document.querySelector('#practice-toggle-button .switch-thumb');
    return thumb && track ? thumb.getBoundingClientRect().left - track.getBoundingClientRect().left : null;
  })()`);
  assert.ok(
    activePracticeThumbOffset > initialDecoysState.practiceThumbOffset + 6,
    `Expected Practice switch thumb to slide right when ON: ${initialDecoysState.practiceThumbOffset} -> ${activePracticeThumbOffset}`
  );
  const practiceDecoysViewports = {};
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    const m = await cdp.eval(`(() => {
      const toggles = [...document.querySelectorAll('.setup-toggles button')].map((b) => {
        const r = b.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
      });
      const decoysTrack = document.querySelector('#decoys-toggle-button .switch-track');
      const decoysThumb = document.querySelector('#decoys-toggle-button .switch-thumb');
      return {
        iw: window.innerWidth,
        ih: window.innerHeight,
        sw: document.documentElement.scrollWidth,
        sh: document.documentElement.scrollHeight,
        decoysThumbOffset: decoysThumb && decoysTrack
          ? decoysThumb.getBoundingClientRect().left - decoysTrack.getBoundingClientRect().left
          : null,
        toggles,
      };
    })()`);
    assert.ok(m.sw <= m.iw && m.sh <= m.ih, `decoys-practice-idle@${vp.key} overflow: ${m.sw}x${m.sh} > ${m.iw}x${m.ih}`);
    if (vp.key === 'landscape667') {
      const distinctRows = new Set(m.toggles.map((t) => t.top));
      assert.equal(distinctRows.size, 1, `667x375 .setup-toggles wrapped into multiple rows: ${JSON.stringify(m.toggles)}`);
      assert.ok(
        m.decoysThumbOffset > initialDecoysState.decoysThumbOffset + 5,
        `Expected 667x375 Decoys switch thumb to slide right when ON: ${initialDecoysState.decoysThumbOffset} -> ${m.decoysThumbOffset}`
      );
      await cdp.screenshot(screenshotsDir, '25_decoys_practice_667x375.png');
    }
    await assertMinTouchTargets(cdp, `decoys-practice@${vp.key}`, [
      '#practice-toggle-button',
      '#decoys-toggle-button',
      '#span-test-button',
      '#rules-guide-button',
    ]);
    await assertButtonsNoWrapOrOverflow(
      cdp,
      `decoys-practice@${vp.key}`,
      '#practice-toggle-button, #decoys-toggle-button, #span-test-button, #rules-guide-button'
    );
    practiceDecoysViewports[vp.key] = `${m.sw}x${m.sh}`;
  }
  await setViewport(cdp, 430, 820, true);
  await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
  await sleep(100);

  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  const darkToggleCr = await measureElementContrast(cdp, '#decoys-toggle-button', {
    minRatio: 4.5,
    label: 'Dark active #decoys-toggle-button',
  });
  const darkSwitchTrackCr = await measureContrastProbes(cdp, [
    {
      key: 'trackVsButton',
      selector: '#decoys-toggle-button .switch-track',
      colorProp: 'backgroundColor',
      bgSelector: '#decoys-toggle-button',
      minRatio: 3.0,
      label: 'Dark active .switch-track vs button',
    },
    {
      key: 'thumbVsTrack',
      selector: '#decoys-toggle-button .switch-thumb',
      colorProp: 'backgroundColor',
      bgSelector: '.switch-track',
      minRatio: 3.0,
      label: 'Dark active .switch-thumb vs track',
    },
  ]);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);

  await reloadAndWait(cdp, '#decoys-toggle-button');
  assert.equal(
    await cdp.eval(`document.querySelector('#decoys-toggle-button')?.getAttribute('aria-checked')`),
    'true',
    'Decoys toggle state must persist across page reload'
  );

  // 2. Verify Rules Guide documents Decoys in ranked modes and Practice
  await cdp.eval(`document.querySelector('#rules-guide-button')?.click()`);
  await sleep(200);
  for (const tabId of ['classic', 'reverse', 'strict', 'spatial-flash', 'practice']) {
    await cdp.eval(`document.querySelector('#guide-tab-${tabId}')?.click()`);
    await sleep(60);
    const guideText = await cdp.eval(`document.querySelector('app-mode-briefing-dialog')?.innerText || ''`);
    assert.match(guideText, /Decoys/i, `Briefing for ${tabId} must mention Decoys`);
  }
  await cdp.eval(`document.querySelector('#briefing-close-button')?.click()`);
  await sleep(200);

  // 3. Start ranked Classic run with Decoys ON: verify badge, retention hold, light decoy contrast, and Replay repeating decoys in dark theme
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click();`);
  await dismissBriefingIfOpen(cdp, { waitForMemorize: true });

  const activeBadge = await cdp.eval(`({
    text: document.querySelector('.decoys-badge')?.textContent?.trim() || '',
    svgs: document.querySelectorAll('.decoys-badge svg').length,
  })`);
  assert.equal(activeBadge.text, 'Decoys · +25%');
  assert.equal(activeBadge.svgs, 0);

  await waitForMessage(cdp, 'Ignore decoys...');
  const lightDecoyCr = await sampleSettledDecoyTile(cdp, 'light', screenshotsDir, '26_decoys_flash_light.png');

  const seq1 = await waitAndReadSequence(cdp, 3, { label: 'Decoys Level 1' });
  const decoys1 = await readRecordedDecoys(cdp);
  assert.equal(decoys1.length, 1, `Level 1 should flash 1 decoy, got ${JSON.stringify(decoys1)}`);
  assert.equal(seq1.includes(decoys1[0]), false, 'Decoy tile must not overlap target sequence');

  // Switch to dark theme during input, trigger 1x Replay (R), verify dark decoy contrast and identical sequence + decoys
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);

  await clearAndTrigger(
    cdp,
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));`
  );
  await waitForMessage(cdp, 'Ignore decoys...');
  const darkDecoyCr = await sampleSettledDecoyTile(cdp, 'dark', screenshotsDir, '27_decoys_flash_dark.png');

  const replayedSeq1 = await waitAndReadSequence(cdp, 3, { label: 'Decoys Level 1 Replay' });
  const replayedDecoys1 = await readRecordedDecoys(cdp);
  assert.deepEqual(replayedSeq1, seq1, 'Replay must repeat identical target sequence');
  assert.deepEqual(replayedDecoys1, decoys1, 'Replay must repeat identical decoy sequence');

  // Switch back to light mode and clear Level 1 -> +8 pts (+25% decoys)
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq1[1]}"]')?.click()`);
  await clearAndTrigger(cdp, `document.querySelector('button[data-tile-id="${seq1[2]}"]')?.click();`);
  await waitForMessage(cdp, 'Round Cleared!');
  const bonusDetail = await cdp.eval(
    `document.querySelector('.round-bonus-detail')?.textContent?.replace(/\\s+/g, ' ').trim() || ''`
  );
  assert.equal(bonusDetail, '+8 pts (+25% decoys)');

  // 4. Wait for Level 2 retention -> input, then intentionally miss to verify Game Over + Stats v5 D tag
  await waitForMessage(cdp, 'Ignore decoys...');
  const seq2 = await waitAndReadSequence(cdp, 4, { label: 'Decoys Level 2' });
  const decoys2 = await readRecordedDecoys(cdp);
  assert.equal(decoys2.length, 1);
  assert.equal(seq2.some((id) => decoys2.includes(id)), false);
  await disconnectSequenceRecorder(cdp);

  const wrong2 = await cdp.eval(`
    [...document.querySelectorAll('button[data-tile-id]')]
      .map((b) => Number(b.dataset.tileId))
      .find((id) => !${JSON.stringify(seq2)}.includes(id))
  `);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[0]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[1]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${seq2[2]}"]')?.click()`);
  await cdp.eval(`document.querySelector('button[data-tile-id="${wrong2}"]')?.click()`);
  await sleep(250);

  const gameOverDecoys = await cdp.eval(`({
    replayText: document.querySelector('#game-over-replay-status')?.textContent?.trim() || '',
    decoysText: document.querySelector('#game-over-decoys-status')?.textContent?.trim() || '',
    scoreValue: document.querySelector('.final-score-value')?.textContent?.trim() || '',
  })`);
  assert.equal(gameOverDecoys.replayText, 'Replay lifeline: Used');
  assert.equal(gameOverDecoys.decoysText, 'Decoys: On (+25%)');
  assert.equal(gameOverDecoys.scoreValue, '8');
  await verifyModalAcrossViewports(cdp, 'app-game-over-dialog', screenshotsDir, '28_decoys_gameover');

  await cdp.eval(
    `[...document.querySelectorAll('app-game-over-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(250);

  const storedV5 = await cdp.eval(`JSON.parse(localStorage.getItem('mnemonic:stats:v5') || '{}')`);
  assert.equal(storedV5.version, 5);
  assert.equal(storedV5.byMode?.classic?.recentRuns?.[0]?.usedDecoys, true);
  assert.equal(storedV5.byMode?.classic?.recentRuns?.[0]?.usedReplay, true);

  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);
  const statsTagProbe = await cdp.eval(`(() => {
    const tag = document.querySelector('.runs-table .decoys-tag');
    const srLabels = [...document.querySelectorAll('.runs-table .run-score .sr-only')].map((el) => el.textContent.trim());
    return {
      tagText: tag?.textContent?.trim() || '',
      ariaHidden: tag?.getAttribute('aria-hidden'),
      srLabels,
      svgCount: document.querySelectorAll('.runs-table svg').length,
    };
  })()`);
  assert.equal(statsTagProbe.tagText, 'D');
  assert.equal(statsTagProbe.ariaHidden, 'true');
  assert.ok(statsTagProbe.srLabels.includes('(decoys active)'));
  assert.equal(statsTagProbe.svgCount, 0);

  const lightStatsTagCr = await measureElementContrast(cdp, '.runs-table .decoys-tag', {
    minRatio: 4.5,
    label: 'Light .decoys-tag',
  });
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await setViewport(cdp, vp.width, vp.height, vp.mobile);
    await sleep(60);
    const statsLayout = await cdp.eval(`(() => {
      const content = document.querySelector('app-stats-dialog .mat-mdc-dialog-content');
      return {
        docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
        contentOverflowX: content ? content.scrollWidth > content.clientWidth + 1 : true,
      };
    })()`);
    assert.equal(statsLayout.docOverflowX, false, `Stats decoys tag docOverflowX at ${vp.key}`);
    assert.equal(statsLayout.contentOverflowX, false, `Stats decoys tag contentOverflowX at ${vp.key}`);
  }
  await setViewport(cdp, 430, 820, true);
  await cdp.screenshot(screenshotsDir, '29_decoys_stats_light.png');

  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(200);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);
  await cdp.eval(`document.querySelector('#stats-button')?.click()`);
  await sleep(250);
  const darkStatsTagCr = await measureElementContrast(cdp, '.runs-table .decoys-tag', {
    minRatio: 4.5,
    label: 'Dark .decoys-tag',
  });
  await cdp.screenshot(screenshotsDir, '30_decoys_stats_dark.png');

  await cdp.eval(`document.querySelector('#reset-stats-button')?.click()`);
  await sleep(120);
  await cdp.eval(`document.querySelector('#confirm-reset-stats')?.click()`);
  await sleep(120);
  await cdp.eval(
    `[...document.querySelectorAll('app-stats-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
  );
  await sleep(200);
  await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
  await sleep(350);

  // 5. Verify Daily Challenge and Span Test ignore Decoys even while decoysEnabled is true
  await reloadAndWait(cdp, '#daily-challenge-button');
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#daily-challenge-button')?.click();`);
  await dismissBriefingIfOpen(cdp, { waitForMemorize: true });
  await waitForMessage(cdp, 'Your turn');
  assert.deepEqual(await readRecordedDecoys(cdp), [], 'Daily Challenge must not flash decoy tiles');
  await disconnectSequenceRecorder(cdp);
  assert.equal(
    await cdp.eval(`Boolean(document.querySelector('.decoys-badge'))`),
    false,
    'Daily Challenge must not activate Decoys'
  );

  await reloadAndWait(cdp, '#span-test-button');
  await installSequenceRecorder(cdp);
  await clearAndTrigger(cdp, `document.querySelector('#span-test-button')?.click();`);
  await dismissBriefingIfOpen(cdp, { waitForMemorize: true });
  await waitForMessage(cdp, 'Your turn');
  assert.deepEqual(await readRecordedDecoys(cdp), [], 'Span Test must not flash decoy tiles');
  await disconnectSequenceRecorder(cdp);
  assert.equal(
    await cdp.eval(`Boolean(document.querySelector('.decoys-badge'))`),
    false,
    'Span Test must not activate Decoys'
  );

  // 6. Verify reduced motion on .tile.decoy during Practice retention and .decoys-toggle after reload, then turn Decoys OFF cleanly
  await reloadAndWait(cdp, '#decoys-toggle-button');
  await cdp.eval(`document.querySelector('#practice-toggle-button')?.click()`);
  await sleep(80);
  await cdp.eval(`document.querySelector('#start-primary-button')?.click()`);
  await dismissBriefingIfOpen(cdp, { waitForMemorize: true });
  await waitForMessage(cdp, 'Ignore decoys...');
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  let reducedDecoyProbe = null;
  for (let i = 0; i < 60; i++) {
    reducedDecoyProbe = await cdp.eval(`(() => {
      const tile = document.querySelector('button.tile.decoy');
      if (!tile) return null;
      const root = getComputedStyle(document.documentElement);
      return {
        tileDur: getComputedStyle(tile).transitionDuration,
        quick: root.getPropertyValue('--motion-dur-quick').trim(),
        fast: root.getPropertyValue('--motion-dur-fast').trim(),
        emphasis: root.getPropertyValue('--motion-dur-emphasis').trim(),
      };
    })()`);
    if (reducedDecoyProbe !== null) break;
    await sleep(25);
  }
  assert.deepEqual(reducedDecoyProbe, {
    tileDur: '0s',
    quick: '0ms',
    fast: '0ms',
    emphasis: '0ms',
  });

  await reloadAndWait(cdp, '#decoys-toggle-button');
  const toggleReducedDur = await cdp.eval(`({
    btn: getComputedStyle(document.querySelector('#decoys-toggle-button')).transitionDuration,
    track: getComputedStyle(document.querySelector('#decoys-toggle-button .switch-track')).transitionDuration,
    thumb: getComputedStyle(document.querySelector('#decoys-toggle-button .switch-thumb')).transitionDuration,
  })`);
  assert.deepEqual(
    toggleReducedDur,
    { btn: '0s', track: '0s', thumb: '0s' },
    'Expected 0s transitionDuration on .decoys-toggle, .switch-track, and .switch-thumb under reduced motion'
  );
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  await cdp.eval(`document.querySelector('#decoys-toggle-button')?.click()`);
  await sleep(80);
  assert.equal(
    await cdp.eval(`document.querySelector('#decoys-toggle-button')?.getAttribute('aria-checked')`),
    'false'
  );
  await setViewport(cdp, 430, 820, true);

  return {
    lightToggleCr,
    darkToggleCr,
    lightSwitchTrackCr,
    darkSwitchTrackCr,
    lightDecoyCr,
    darkDecoyCr,
    lightStatsTagCr,
    darkStatsTagCr,
    practiceDecoysViewports,
    replayRepeatedDecoys: true,
    exclusionsVerified: true,
    reducedMotionVerified: true,
  };
}
