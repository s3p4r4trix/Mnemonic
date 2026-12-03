import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  clearAndTrigger,
  disconnectSequenceRecorder,
  dismissBriefingIfOpen,
  installSequenceRecorder,
  setViewport,
  sleep,
  startStaticServer,
  waitAndReadSequence,
  waitForHttp,
  withIsolatedChrome,
} from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import {
  PIXEL_10_VIEWPORT,
  RESPONSIVE_VIEWPORTS,
  assertDialogSurfaceAtCurrentViewport,
  assertMinTouchTargets,
} from './responsive.mjs';
import { measureContrastProbes } from './theme.mjs';

const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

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

async function verifyStandalonePixel10(subpathUrl, screenshotsDir) {
  return withIsolatedChrome(
    subpathUrl,
    async (cdp) => {
      await cdp.send('Emulation.setUserAgentOverride', {
        userAgent:
          'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36',
      });
      await normalReloadAndWait(cdp, '#start-primary-button');
      await setViewport(
        cdp,
        PIXEL_10_VIEWPORT.width,
        PIXEL_10_VIEWPORT.height,
        PIXEL_10_VIEWPORT.mobile
      );

      // Simulate beforeinstallprompt firing to verify standalone mode keeps #pwa-install-banner suppressed
      await cdp.eval(`(() => {
        const ev = new Event('beforeinstallprompt', { cancelable: true });
        ev.prompt = async () => {};
        ev.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'android' });
        window.dispatchEvent(ev);
      })()`);
      await sleep(100);

      const themeChecks = {};
      for (const theme of ['light', 'dark']) {
        const isDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
        if ((theme === 'dark') !== isDark) {
          await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
          await sleep(350);
        }

        const expectedMeta = theme === 'dark' ? '#11101a' : '#f8f7fc';
        const expectedBg = theme === 'dark' ? 'rgb(17, 16, 26)' : 'rgb(248, 247, 252)';

        const layout = await cdp.eval(`(() => {
          const html = document.documentElement;
          const body = document.body;
          const main = document.querySelector('.main-container');
          const header = document.querySelector('.app-header');
          const gameArea = document.querySelector('.game-area');
          const htmlR = html.getBoundingClientRect();
          const bodyR = body.getBoundingClientRect();
          const mainR = main?.getBoundingClientRect();
          const headerCs = header && getComputedStyle(header);
          const gameCs = gameArea && getComputedStyle(gameArea);
          return {
            standaloneMatch: window.matchMedia('(display-mode: standalone)').matches,
            hasThemeClass: html.classList.contains(${JSON.stringify(theme)}),
            bodyHasThemeClass: body.classList.contains('light') || body.classList.contains('dark'),
            themeColorMeta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '',
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            scrollWidth: html.scrollWidth,
            scrollHeight: html.scrollHeight,
            htmlHeight: Math.round(htmlR.height),
            htmlBottom: Math.round(htmlR.bottom),
            bodyHeight: Math.round(bodyR.height),
            bodyBottom: Math.round(bodyR.bottom),
            mainHeight: Math.round(mainR?.height || 0),
            mainBottom: Math.round(mainR?.bottom || 0),
            htmlBg: getComputedStyle(html).backgroundColor,
            bodyBg: getComputedStyle(body).backgroundColor,
            installBannerPresent: Boolean(document.querySelector('#pwa-install-banner')),
            headerPadTop: parseFloat(headerCs?.paddingTop || '0'),
            headerPadLeft: parseFloat(headerCs?.paddingLeft || '0'),
            headerPadRight: parseFloat(headerCs?.paddingRight || '0'),
            gamePadBottom: parseFloat(gameCs?.paddingBottom || '0'),
          };
        })()`);

        assert.equal(layout.standaloneMatch, true, `Pixel 10 ${theme}: display-mode: standalone must match`);
        assert.equal(layout.hasThemeClass, true, `Pixel 10 ${theme}: <html> missing .${theme}`);
        assert.equal(layout.bodyHasThemeClass, false, `Pixel 10 ${theme}: <body> must not carry theme class`);
        assert.equal(layout.themeColorMeta, expectedMeta, `Pixel 10 ${theme}: theme-color mismatch`);
        assert.equal(layout.installBannerPresent, false, `Pixel 10 ${theme}: #pwa-install-banner must hide in standalone`);
        assert.ok(layout.scrollWidth <= layout.innerWidth, `Pixel 10 ${theme}: horizontal overflow`);
        assert.ok(layout.scrollHeight <= layout.innerHeight, `Pixel 10 ${theme}: vertical overflow`);
        assert.ok(layout.htmlHeight >= layout.innerHeight && layout.htmlBottom >= layout.innerHeight, `Pixel 10 ${theme}: <html> failed 100dvh fill`);
        assert.ok(layout.bodyHeight >= layout.innerHeight && layout.bodyBottom >= layout.innerHeight, `Pixel 10 ${theme}: <body> failed 100dvh fill`);
        assert.ok(layout.mainHeight >= layout.innerHeight && layout.mainBottom >= layout.innerHeight, `Pixel 10 ${theme}: .main-container failed 100dvh fill`);
        assert.equal(layout.htmlBg, expectedBg, `Pixel 10 ${theme}: html surface mismatch`);
        assert.equal(layout.bodyBg, expectedBg, `Pixel 10 ${theme}: body surface mismatch`);
        assert.ok(layout.headerPadTop >= 12 && layout.headerPadLeft >= 16 && layout.headerPadRight >= 16, `Pixel 10 ${theme}: header safe-area padding too small`);
        assert.ok(layout.gamePadBottom >= 20, `Pixel 10 ${theme}: bottom safe-area padding too small`);

        await cdp.screenshot(screenshotsDir, `pwa_standalone_412x915_${theme}.png`);

        // Open Stats dialog to confirm .cdk-overlay-container inset: 0 and safe-area wrapper padding
        await cdp.eval(`document.querySelector('#stats-button')?.click()`);
        await sleep(200);
        await assertDialogSurfaceAtCurrentViewport(cdp, 'app-stats-dialog', `standalone-412-${theme}`);
        const overlay = await cdp.eval(`(() => {
          const oc = document.querySelector('.cdk-overlay-container');
          const ow = document.querySelector('.cdk-global-overlay-wrapper');
          const cs = oc && getComputedStyle(oc);
          const r = oc?.getBoundingClientRect();
          return {
            top: cs?.top,
            right: cs?.right,
            bottom: cs?.bottom,
            left: cs?.left,
            width: Math.round(r?.width || 0),
            height: Math.round(r?.height || 0),
            hasWrapper: Boolean(ow),
          };
        })()`);
        assert.deepEqual(overlay, {
          top: '0px',
          right: '0px',
          bottom: '0px',
          left: '0px',
          width: PIXEL_10_VIEWPORT.width,
          height: PIXEL_10_VIEWPORT.height,
          hasWrapper: true,
        });
        await cdp.eval(
          `[...document.querySelectorAll('app-stats-dialog button')].find((b) => b.textContent.trim() === 'Close')?.click()`
        );
        await sleep(200);

        themeChecks[theme] = {
          themeColor: layout.themeColorMeta,
          fillHeight: `${layout.mainHeight}px`,
          overlay: `${overlay.width}x${overlay.height}`,
        };
      }

      assert.deepEqual(cdp.consoleErrors, [], `Standalone Pixel 10 console errors: ${cdp.consoleErrors.join('; ')}`);
      return themeChecks;
    },
    {
      windowSize: `${PIXEL_10_VIEWPORT.width},${PIXEL_10_VIEWPORT.height}`,
      profilePrefix: 'mnemonic-pwa-standalone-e2e-',
      appMode: true,
    }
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
    assert.equal(manifest.theme_color, '#252238');
    assert.equal(manifest.background_color, '#252238');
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
    const mainResult = await withIsolatedChrome(
      subpathUrl,
      async (cdp) => {
        await waitForPagePredicate(
          cdp,
          `document.querySelector('h1')?.textContent?.trim() === 'Mnemonic'`,
          'initial Mnemonic boot at /Mnemonic/'
        );

    const linkHrefs = await cdp.eval(`({
      colorSchemeMeta: document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'),
      appleCapable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content'),
      appleStatusBar: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content'),
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href'),
      apple: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
      svgIcon: document.querySelector('link[rel="icon"][type="image/svg+xml"]')?.getAttribute('href'),
    })`);
    assert.deepEqual(linkHrefs, {
      colorSchemeMeta: 'light dark',
      appleCapable: 'yes',
      appleStatusBar: 'black-translucent',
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

    // 6. Verify #pwa-install-banner triggered by real Chrome beforeinstallprompt, contrast, responsive layout, and Later persistence
    await waitForPagePredicate(cdp, `Boolean(document.querySelector('#pwa-install-banner'))`, 'PWA install banner');
    assert.equal(
      await cdp.eval(`document.querySelector('#pwa-install-action-button')?.textContent?.trim()`),
      'Install'
    );
    await measureContrastProbes(cdp, [
      {
        key: 'installText',
        selector: '#pwa-install-banner .pwa-update-text',
        bgSelector: '#pwa-install-banner',
        minRatio: 4.5,
        label: 'light #pwa-install-banner text',
      },
      {
        key: 'installActionBtn',
        selector: '#pwa-install-action-button',
        minRatio: 4.5,
        label: 'light #pwa-install-action-button',
      },
      {
        key: 'installDismissBtn',
        selector: '#pwa-install-dismiss-button',
        bgSelector: '#pwa-install-banner',
        minRatio: 4.5,
        label: 'light #pwa-install-dismiss-button',
      },
    ]);
    for (const vp of RESPONSIVE_VIEWPORTS) {
      await setViewport(cdp, vp.width, vp.height, vp.mobile);
      const installLayout = await cdp.eval(`(() => ({
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      }))()`);
      assert.ok(
        installLayout.scrollWidth <= installLayout.innerWidth,
        `PWA install banner @${vp.key} horizontal overflow: ${installLayout.scrollWidth} > ${installLayout.innerWidth}`
      );
      assert.ok(
        installLayout.scrollHeight <= installLayout.innerHeight,
        `PWA install banner @${vp.key} vertical overflow: ${installLayout.scrollHeight} > ${installLayout.innerHeight}`
      );
      await assertMinTouchTargets(cdp, `pwa-install-banner@${vp.key}`, [
        '#pwa-install-action-button',
        '#pwa-install-dismiss-button',
      ]);
      await verifyInlineIcons(cdp, `pwa-install-banner@${vp.key}`, {
        scope: '#pwa-install-banner',
        minCount: 1,
        requiredSelectors: ['#pwa-install-action-button app-icon[data-icon="download"] svg'],
        iconFreeSelectors: ['#pwa-install-dismiss-button'],
      });
      await assertButtonsNoWrapOrOverflow(
        cdp,
        `pwa-install-banner@${vp.key}`,
        '#pwa-install-banner button'
      );
      if (vp.key === 'mobile320' || vp.key === 'landscape667') {
        await cdp.screenshot(screenshotsDir, `pwa_install_banner_${vp.key}.png`);
      }
    }
    await setViewport(cdp, 430, 820, true);
    await cdp.eval(`document.querySelector('#pwa-install-dismiss-button')?.click()`);
    await sleep(100);
    assert.equal(
      await cdp.eval(`document.querySelector('#pwa-install-banner') === null`),
      true,
      'Clicking Later must dismiss install banner'
    );
    assert.equal(
      await cdp.eval(`localStorage.getItem('mnemonic:install-dismissed')`),
      '1',
      'Install dismissal must persist in localStorage'
    );
    await normalReloadAndWait(cdp, '#start-primary-button');
    await sleep(300);
    assert.equal(
      await cdp.eval(`document.querySelector('#pwa-install-banner') === null`),
      true,
      'Dismissed install banner must stay hidden across reload'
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
      },
      { profilePrefix: 'mnemonic-pwa-e2e-', readySelector: null }
    );

    const standalonePixel10 = await verifyStandalonePixel10(subpathUrl, screenshotsDir);
    return {
      ...mainResult,
      standalonePixel10,
    };
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }
}
