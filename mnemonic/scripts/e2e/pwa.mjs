import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CdpClient,
  clearAndTrigger,
  disconnectSequenceRecorder,
  dismissBriefingIfOpen,
  findChromeBinary,
  installSequenceRecorder,
  pickFreePort,
  setViewport,
  sleep,
  startStaticServer,
  waitAndReadSequence,
  waitForCdp,
  waitForHttp,
} from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import { RESPONSIVE_VIEWPORTS, assertMinTouchTargets } from './responsive.mjs';
import { measureContrastProbes } from './theme.mjs';

const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function signalProcessTree(child, signal) {
  if (!(child?.pid > 0)) return;
  if (process.platform !== 'win32') {
    try {
      process.kill(-child.pid, signal);
    } catch {
      // Ignore ESRCH when process group has already exited
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Ignore when main process has already exited
  }
}

async function removeTempDir(dirPath) {
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      rmSync(dirPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      return;
    } catch (err) {
      const code = err?.code;
      if (code !== 'ENOTEMPTY' && code !== 'EBUSY' && code !== 'EPERM') {
        console.warn(`Warning: unable to remove temporary Chrome profile ${dirPath}:`, err?.message || err);
        return;
      }
      await sleep(100);
    }
  }
  try {
    rmSync(dirPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch (err) {
    console.warn(`Warning: unable to remove temporary Chrome profile ${dirPath}:`, err?.message || err);
  }
}

function sha1Hex(text) {
  return createHash('sha1').update(text, 'utf8').digest('hex');
}

function readPngDimensions(buf) {
  assert.ok(buf.length >= 24, 'PNG buffer too short');
  assert.equal(buf.subarray(0, 8).equals(PNG_MAGIC), true, 'Invalid PNG signature');
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', 'PNG missing IHDR chunk');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

async function waitForPagePredicate(cdp, expr, label, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await cdp.eval(expr);
      if (value) return value;
    } catch {
      // Ignore transient navigation execution-context resets during reload
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function normalReloadAndWait(cdp, readySelector, timeoutMs = 10000) {
  await cdp.eval(`window.__pwaReloadSentinel = true`);
  await cdp.send('Page.reload', { ignoreCache: false });
  return waitForPagePredicate(
    cdp,
    `!window.__pwaReloadSentinel && Boolean(document.querySelector(${JSON.stringify(readySelector)}))`,
    `reload waiting for "${readySelector}"`,
    timeoutMs
  );
}

/**
 * Verifies PWA manifest, Ink & Iris icons, GitHub Pages subpath SW caching,
 * true offline reload and gameplay, real v2 cache invalidation, and #pwa-update-banner UX.
 */
export async function verifyPwaSubpathOfflineAndUpdates(docsDir, screenshotsDir) {
  const baseIndexHtml = readFileSync(join(docsDir, 'index.html'), 'utf8');
  const baseNgsw = JSON.parse(readFileSync(join(docsDir, 'ngsw.json'), 'utf8'));

  let activeVersion = 'v1';

  const getOverride = (relPath) => {
    if (activeVersion === 'v1') return null;
    const marker = `<!-- pwa-e2e-${activeVersion} -->`;
    const versionHtml = baseIndexHtml.replace('</body>', `${marker}</body>`);
    if (relPath === 'index.html' || relPath === '') {
      return {
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: versionHtml,
      };
    }
    if (relPath === 'ngsw.json') {
      const bump = activeVersion === 'v2' ? 1000 : 2000;
      const nextNgsw = {
        ...baseNgsw,
        timestamp: Number(baseNgsw.timestamp || Date.now()) + bump,
        hashTable: {
          ...baseNgsw.hashTable,
          './index.html': sha1Hex(versionHtml),
        },
      };
      return {
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(nextNgsw, null, 2),
      };
    }
    return null;
  };

  const { server, url: subpathUrl } = await startStaticServer(docsDir, {
    mountPath: '/Mnemonic/',
    getOverride,
  });

  const origin = new URL(subpathUrl).origin;
  const userDataDir = mkdtempSync(join(tmpdir(), 'mnemonic-pwa-e2e-'));
  let chrome = null;
  let ws = null;
  let cdp = null;

  try {
    await waitForHttp(subpathUrl);

    // 1. Verify root paths return 404 while /Mnemonic/ serves valid manifest & PNG/SVG icons
    for (const rootPath of [
      '/index.html',
      '/manifest.webmanifest',
      '/ngsw-worker.js',
      '/icons/icon-192x192.png',
      '/og-preview.png',
    ]) {
      const res = await fetch(`${origin}${rootPath}`);
      assert.equal(res.status, 404, `Root path ${rootPath} should return 404 under /Mnemonic/ mount`);
    }

    const ogPreviewRes = await fetch(`${subpathUrl}og-preview.png`);
    assert.equal(ogPreviewRes.status, 200);
    assert.match(ogPreviewRes.headers.get('content-type') || '', /image\/png/i);
    assert.deepEqual(readPngDimensions(Buffer.from(await ogPreviewRes.arrayBuffer())), {
      width: 1200,
      height: 630,
    });
    assert.equal(
      (baseNgsw.assetGroups || []).some((g) => (g.urls || []).some((u) => u.includes('og-preview.png'))),
      false,
      'ngsw.json assetGroups must exclude og-preview.png'
    );

    const manifestRes = await fetch(`${subpathUrl}manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    assert.match(manifestRes.headers.get('content-type') || '', /application\/manifest\+json/i);
    const manifest = await manifestRes.json();
    assert.equal(manifest.id, './');
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.orientation, 'any');
    assert.equal(manifest.theme_color, '#11101a');
    assert.equal(manifest.background_color, '#11101a');
    assert.equal(manifest.icons.length, 4);

    const expectedIcons = [
      { path: 'icons/icon-192x192.png', size: 192, purpose: 'any' },
      { path: 'icons/icon-512x512.png', size: 512, purpose: 'any' },
      { path: 'icons/icon-maskable-192x192.png', size: 192, purpose: 'maskable' },
      { path: 'icons/icon-maskable-512x512.png', size: 512, purpose: 'maskable' },
    ];
    for (let i = 0; i < expectedIcons.length; i++) {
      const exp = expectedIcons[i];
      const entry = manifest.icons[i];
      assert.equal(entry.src, exp.path);
      assert.equal(entry.sizes, `${exp.size}x${exp.size}`);
      assert.equal(entry.purpose, exp.purpose);
      const iconRes = await fetch(`${subpathUrl}${exp.path}`);
      assert.equal(iconRes.status, 200);
      assert.match(iconRes.headers.get('content-type') || '', /image\/png/i);
      const dims = readPngDimensions(Buffer.from(await iconRes.arrayBuffer()));
      assert.deepEqual(dims, { width: exp.size, height: exp.size });
    }

    const appleRes = await fetch(`${subpathUrl}icons/apple-touch-icon.png`);
    assert.equal(appleRes.status, 200);
    assert.deepEqual(readPngDimensions(Buffer.from(await appleRes.arrayBuffer())), { width: 180, height: 180 });

    const svgRes = await fetch(`${subpathUrl}icons/icon.svg`);
    assert.equal(svgRes.status, 200);
    assert.match(svgRes.headers.get('content-type') || '', /image\/svg\+xml/i);

    // 2. Launch isolated Chrome against /Mnemonic/
    const debugPort = await pickFreePort();
    const chromeBin = findChromeBinary();
    let launchError = null;
    chrome = spawn(
      chromeBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        `--user-data-dir=${userDataDir}`,
        `--remote-debugging-port=${debugPort}`,
        '--window-size=430,820',
        subpathUrl,
      ],
      { stdio: 'ignore', detached: process.platform !== 'win32' }
    );
    chrome.on('error', (err) => {
      launchError = err;
    });
    if (launchError) throw launchError;

    const wsUrl = await waitForCdp(debugPort);
    if (launchError) throw launchError;
    ws = new WebSocket(wsUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      ws.addEventListener('open', resolveOpen);
      ws.addEventListener('error', rejectOpen);
    });

    cdp = new CdpClient(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await setViewport(cdp, 430, 820, true);

    await waitForPagePredicate(
      cdp,
      `document.querySelector('h1')?.textContent?.trim() === 'Mnemonic Trainer'`,
      'initial Mnemonic Trainer boot at /Mnemonic/'
    );

    const linkHrefs = await cdp.eval(`({
      colorSchemeMeta: document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'),
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href'),
      apple: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
      svgIcon: document.querySelector('link[rel="icon"][type="image/svg+xml"]')?.getAttribute('href'),
    })`);
    assert.deepEqual(linkHrefs, {
      colorSchemeMeta: 'light dark',
      manifest: 'manifest.webmanifest',
      apple: 'icons/apple-touch-icon.png',
      svgIcon: 'icons/icon.svg',
    });

    const expectedAppUrls = (baseNgsw.assetGroups?.find((g) => g.name === 'app')?.urls || []).map(
      (url) => `${new URL(subpathUrl).pathname}${url.replace(/^\.\//, '')}`
    );
    assert.ok(expectedAppUrls.length > 0, 'ngsw.json missing app assetGroup URLs');

    // Wait for SW registration, active worker at /Mnemonic/, and ALL prefetched app URLs in ngsw: caches
    const swStatus = await waitForPagePredicate(
      cdp,
      `(async () => {
        if (!('serviceWorker' in navigator)) return null;
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg || !reg.active) return null;
        const cacheNames = await caches.keys();
        const appCacheName = cacheNames.find((name) => name.includes(':app:cache'));
        if (!appCacheName) return null;
        const appCache = await caches.open(appCacheName);
        const cachedKeys = (await appCache.keys()).map((r) => new URL(r.url).pathname);
        const expected = ${JSON.stringify(expectedAppUrls)};
        if (!expected.every((p) => cachedKeys.includes(p))) return null;
        return {
          scope: reg.scope,
          scriptURL: reg.active.scriptURL,
          hasController: Boolean(navigator.serviceWorker.controller),
          cacheCount: cacheNames.length,
          cachedCount: cachedKeys.length,
        };
      })()`,
      'active subpath service worker and full app prefetch cache',
      20000
    );
    assert.equal(swStatus.scope, subpathUrl);
    assert.equal(swStatus.scriptURL, `${subpathUrl}ngsw-worker.js`);

    if (!swStatus.hasController) {
      await normalReloadAndWait(cdp, '#start-primary-button');
    }
    const controllerScript = await waitForPagePredicate(
      cdp,
      `navigator.serviceWorker.controller?.scriptURL || null`,
      'service worker controller after claim/reload'
    );
    assert.equal(controllerScript, `${subpathUrl}ngsw-worker.js`);

    // 3. True offline reload + playable Level 1 round
    const offlineFailedStart = cdp.failedRequests.length;
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await normalReloadAndWait(cdp, '#start-primary-button');

    const offlineLocalFailures = cdp.failedRequests
      .slice(offlineFailedStart)
      .filter((entry) => entry.url.startsWith(origin));
    assert.deepEqual(
      offlineLocalFailures,
      [],
      `Offline reload had local request failures: ${JSON.stringify(offlineLocalFailures)}`
    );

    // Select Speed preset so Level 1 finishes briskly offline
    await cdp.eval(`document.querySelector('[aria-label="Speed preset"] button:nth-child(3)')?.click()`);
    await sleep(80);
    await installSequenceRecorder(cdp);
    await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click()`);
    await dismissBriefingIfOpen(cdp, { waitForOpen: true });
    const offlineSeq = await waitAndReadSequence(cdp, 3, { label: 'PWA offline Level 1' });
    await disconnectSequenceRecorder(cdp);

    for (const tileId of offlineSeq) {
      await cdp.eval(`document.querySelector('button[data-tile-id="${tileId}"]')?.click()`);
    }
    const offlineCleared = await waitForPagePredicate(
      cdp,
      `document.querySelector('.round-cleared-banner')?.textContent?.trim() || null`,
      'offline Round Cleared! banner'
    );
    assert.equal(offlineCleared, 'Round Cleared!');

    // Restore online and reload cleanly to idle before testing v2 invalidation
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await normalReloadAndWait(cdp, '#start-primary-button');

    // 4. Real v2 ngsw.json cache invalidation -> VERSION_READY -> #pwa-update-banner
    activeVersion = 'v2';
    await normalReloadAndWait(cdp, '#start-primary-button');

    const bannerInfo = await waitForPagePredicate(
      cdp,
      `(() => {
        const banner = document.querySelector('#pwa-update-banner');
        if (!banner) return null;
        return {
          role: banner.getAttribute('role'),
          ariaLive: banner.getAttribute('aria-live'),
          ariaAtomic: banner.getAttribute('aria-atomic'),
          text: banner.querySelector('.pwa-update-text')?.textContent?.trim() || '',
          applyText: banner.querySelector('#pwa-update-apply-button')?.textContent?.trim() || '',
          dismissText: banner.querySelector('#pwa-update-dismiss-button')?.textContent?.trim() || '',
          dismissSvgs: banner.querySelectorAll('#pwa-update-dismiss-button svg').length,
        };
      })()`,
      'VERSION_READY #pwa-update-banner',
      15000
    );
    assert.deepEqual(bannerInfo, {
      role: 'status',
      ariaLive: 'polite',
      ariaAtomic: 'true',
      text: 'A new version is ready.',
      applyText: 'Reload',
      dismissText: 'Later',
      dismissSvgs: 0,
    });

    // Responsive, touch target, icon, and contrast audit across 4 viewports in light & dark themes
    const bannerViewportChecks = {};
    for (const theme of ['light', 'dark']) {
      const isDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
      if ((theme === 'dark') !== isDark) {
        await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
        await sleep(350);
      }

      const contrast = await measureContrastProbes(cdp, [
        {
          key: 'bannerText',
          selector: '.pwa-update-text',
          bgSelector: '#pwa-update-banner',
          minRatio: 4.5,
          label: `${theme} #pwa-update-banner text`,
        },
        {
          key: 'applyBtn',
          selector: '#pwa-update-apply-button',
          minRatio: 4.5,
          label: `${theme} #pwa-update-apply-button`,
        },
        {
          key: 'dismissBtn',
          selector: '#pwa-update-dismiss-button',
          bgSelector: '#pwa-update-banner',
          minRatio: 4.5,
          label: `${theme} #pwa-update-dismiss-button`,
        },
      ]);

      const vpSummary = {};
      for (const vp of RESPONSIVE_VIEWPORTS) {
        await setViewport(cdp, vp.width, vp.height, vp.mobile);
        const layout = await cdp.eval(`(() => {
          const header = document.querySelector('.app-header');
          const headerCs = header && getComputedStyle(header);
          const headerRect = header?.getBoundingClientRect();
          const banner = document.querySelector('#pwa-update-banner')?.getBoundingClientRect();
          const stats = document.querySelector('.stats')?.getBoundingClientRect();
          const applyBtn = document.querySelector('#pwa-update-apply-button')?.getBoundingClientRect();
          const dismissBtn = document.querySelector('#pwa-update-dismiss-button')?.getBoundingClientRect();
          return {
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            scrollWidth: document.documentElement.scrollWidth,
            scrollHeight: document.documentElement.scrollHeight,
            headerInnerWidth: headerRect && headerCs
              ? headerRect.width - parseFloat(headerCs.paddingLeft) - parseFloat(headerCs.paddingRight)
              : 0,
            bannerWidth: banner?.width || 0,
            statsWidth: stats?.width || 0,
            bannerBottom: banner?.bottom || 0,
            applyHeight: applyBtn?.height || 0,
            dismissHeight: dismissBtn?.height || 0,
          };
        })()`);
        assert.ok(
          layout.scrollWidth <= layout.innerWidth,
          `PWA banner ${theme}@${vp.key} horizontal overflow: ${layout.scrollWidth} > ${layout.innerWidth}`
        );
        assert.ok(
          layout.scrollHeight <= layout.innerHeight,
          `PWA banner ${theme}@${vp.key} vertical overflow: ${layout.scrollHeight} > ${layout.innerHeight}`
        );
        assert.ok(
          Math.abs(layout.bannerWidth - layout.headerInnerWidth) <= 4,
          `PWA banner width ${layout.bannerWidth} misaligned with header inner ${layout.headerInnerWidth} at ${theme}@${vp.key}`
        );
        if (vp.key !== 'landscape667') {
          assert.ok(
            Math.abs(layout.bannerWidth - layout.statsWidth) <= 2,
            `PWA banner width ${layout.bannerWidth} misaligned with stats ${layout.statsWidth} at ${theme}@${vp.key}`
          );
        }
        await assertMinTouchTargets(cdp, `pwa-banner-${theme}@${vp.key}`, [
          '#pwa-update-apply-button',
          '#pwa-update-dismiss-button',
        ]);
        await verifyInlineIcons(cdp, `pwa-banner-${theme}@${vp.key}`, {
          scope: '#pwa-update-banner',
          minCount: 1,
          requiredSelectors: ['#pwa-update-apply-button app-icon[data-icon="retry"] svg'],
          iconFreeSelectors: ['#pwa-update-dismiss-button'],
        });
        await assertButtonsNoWrapOrOverflow(
          cdp,
          `pwa-banner-${theme}@${vp.key}`,
          '#pwa-update-banner button'
        );
        await cdp.screenshot(screenshotsDir, `pwa_banner_${theme}_${vp.key}.png`);
        vpSummary[vp.key] = {
          scrollHeight: layout.scrollHeight,
          innerHeight: layout.innerHeight,
        };
      }
      bannerViewportChecks[theme] = { contrast, viewports: vpSummary };
    }

    // Return to light mode + default viewport, check prefers-reduced-motion: reduce
    await setViewport(cdp, 430, 820, true);
    if (await cdp.eval(`document.documentElement.classList.contains('dark')`)) {
      await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
      await sleep(350);
    }

    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await sleep(80);
    const reducedMotion = await cdp.eval(`(() => {
      const root = getComputedStyle(document.documentElement);
      const banner = document.querySelector('#pwa-update-banner');
      const cs = banner ? getComputedStyle(banner) : null;
      return {
        quick: root.getPropertyValue('--motion-dur-quick').trim(),
        fast: root.getPropertyValue('--motion-dur-fast').trim(),
        emphasis: root.getPropertyValue('--motion-dur-emphasis').trim(),
        bannerAnimation: cs?.animationName || null,
        bannerTransition: cs?.transitionDuration || null,
      };
    })()`);
    assert.deepEqual(reducedMotion, {
      quick: '0ms',
      fast: '0ms',
      emphasis: '0ms',
      bannerAnimation: 'none',
      bannerTransition: '0s',
    });
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });

    // Verify gating: banner disappears during active play and reappears on 'over'
    await installSequenceRecorder(cdp);
    await clearAndTrigger(cdp, `document.querySelector('#start-primary-button')?.click()`);
    await dismissBriefingIfOpen(cdp);
    const hiddenDuringSequence = await cdp.eval(`document.querySelector('#pwa-update-banner') === null`);
    assert.equal(hiddenDuringSequence, true, 'Update banner must hide during active sequence playback');

    const gatingSeq = await waitAndReadSequence(cdp, 3, { label: 'PWA gating run' });
    await disconnectSequenceRecorder(cdp);
    assert.equal(
      await cdp.eval(`document.querySelector('#pwa-update-banner') === null`),
      true,
      'Update banner must remain hidden during active input'
    );

    const wrongIds = await cdp.eval(`
      [...document.querySelectorAll('button[data-tile-id]')]
        .map((b) => Number(b.dataset.tileId))
        .filter((id) => !${JSON.stringify(gatingSeq)}.includes(id))
        .slice(0, 3)
    `);
    for (const id of wrongIds) {
      await cdp.eval(`document.querySelector('button[data-tile-id="${id}"]')?.click()`);
    }
    await waitForPagePredicate(cdp, `Boolean(document.querySelector('app-game-over-dialog'))`, 'GameOver dialog');
    await cdp.eval(
      `[...document.querySelectorAll('app-game-over-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
    );
    await sleep(250);
    assert.equal(
      await cdp.eval(`Boolean(document.querySelector('#pwa-update-banner'))`),
      true,
      'Update banner must reappear on game over'
    );

    // Click Reload and verify genuine activation of v2 HTML
    await cdp.eval(`window.__beforePwaApply = true`);
    await cdp.eval(`document.querySelector('#pwa-update-apply-button')?.click()`);
    const activatedV2 = await waitForPagePredicate(
      cdp,
      `!window.__beforePwaApply && Boolean(document.querySelector('#start-primary-button')) && document.documentElement.innerHTML.includes('pwa-e2e-v2')`,
      'Reload activating v2 cached index.html',
      10000
    );
    assert.equal(activatedV2, true);
    assert.equal(
      await cdp.eval(`document.querySelector('#pwa-update-banner') === null`),
      true,
      'Update banner must stay hidden after activating v2'
    );

    // 5. Real v3 invalidation + Later dismissal
    activeVersion = 'v3';
    await normalReloadAndWait(cdp, '#start-primary-button');
    await waitForPagePredicate(cdp, `Boolean(document.querySelector('#pwa-update-banner'))`, 'v3 update banner', 15000);
    await cdp.eval(`document.querySelector('#pwa-update-dismiss-button')?.click()`);
    await sleep(100);
    assert.equal(
      await cdp.eval(`document.querySelector('#pwa-update-banner') === null`),
      true,
      'Clicking Later must dismiss update banner for the session'
    );

    assert.deepEqual(cdp.consoleErrors, [], `PWA E2E unexpected console errors: ${cdp.consoleErrors.join('; ')}`);

    return {
      subpathUrl,
      swScope: swStatus.scope,
      cachedAssets: swStatus.cachedCount,
      offlineRoundCleared: offlineCleared,
      v2Activated: true,
      v3Dismissed: true,
      bannerViewportChecks,
      reducedMotion,
    };
  } finally {
    const sentGracefulClose = Boolean(cdp && ws?.readyState === WebSocket.OPEN);
    if (sentGracefulClose) {
      let closeTimeoutId = null;
      await Promise.race([
        cdp.send('Browser.close').catch(() => {}),
        new Promise((resolveTimeout) => {
          closeTimeoutId = setTimeout(resolveTimeout, 500);
        }),
      ]);
      clearTimeout(closeTimeoutId);
    }
    if (ws) ws.close();
    if (chrome) {
      if (chrome.exitCode === null && chrome.signalCode === null) {
        await new Promise((resolveExit) => {
          let settled = false;
          let termTimer = null;
          let killTimer = null;
          let giveUpTimer = null;
          const finish = () => {
            if (settled) return;
            settled = true;
            chrome.off('close', finish);
            clearTimeout(termTimer);
            clearTimeout(killTimer);
            clearTimeout(giveUpTimer);
            resolveExit();
          };
          chrome.once('close', finish);
          const termDelayMs = sentGracefulClose ? 1000 : 0;
          termTimer = setTimeout(() => {
            if (chrome.exitCode === null && chrome.signalCode === null) {
              signalProcessTree(chrome, 'SIGTERM');
            }
          }, termDelayMs);
          killTimer = setTimeout(() => {
            if (chrome.exitCode === null && chrome.signalCode === null) {
              signalProcessTree(chrome, 'SIGKILL');
            }
          }, termDelayMs + 1500);
          giveUpTimer = setTimeout(finish, termDelayMs + 2500);
        });
      }
      signalProcessTree(chrome, 'SIGKILL');
    }
    await new Promise((resolveClose) => server.close(resolveClose));
    await removeTempDir(userDataDir);
  }
}
