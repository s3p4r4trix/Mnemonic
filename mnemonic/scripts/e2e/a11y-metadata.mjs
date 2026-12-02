import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setViewport, sleep } from './cdp.mjs';
import { assertButtonsNoWrapOrOverflow, verifyInlineIcons } from './icons.mjs';
import { RESPONSIVE_VIEWPORTS, assertMinTouchTargets } from './responsive.mjs';
import { contrastRatio, parseRgbString } from './theme.mjs';

const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CANONICAL_URL = 'https://s3p4r4trix.github.io/Mnemonic/';
const PREVIEW_IMAGE_URL = 'https://s3p4r4trix.github.io/Mnemonic/og-preview.png';

function readPngDimensions(buf) {
  assert.ok(buf.length >= 24, 'PNG buffer too short');
  assert.equal(buf.subarray(0, 8).equals(PNG_MAGIC), true, 'Invalid PNG signature');
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', 'PNG missing IHDR chunk');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function blendRgba(fg, bg, alpha) {
  return {
    r: Math.round(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.round(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.round(fg.b * alpha + bg.b * (1 - alpha)),
    a: 1,
  };
}

function extractPatternColor(backgroundImage, label) {
  const matches = backgroundImage.match(/rgba?\([^)]+\)/g) || [];
  const visible = matches.map((s) => parseRgbString(s)).filter((c) => c && c.a > 0);
  assert.ok(visible.length > 0, `${label}: expected visible pattern color in "${backgroundImage}"`);
  return visible[0];
}

/**
 * Verifies <head> SEO/social tags, live og-preview.png response, relative PWA links, and ngsw exclusion.
 */
export async function verifyLaunchMetadataAndPreview(cdp, { targetUrl, docsDir }) {
  const head = await cdp.eval(`(() => {
    const metaBy = (attr, key) =>
      document.querySelector('meta[' + attr + '="' + key + '"]')?.getAttribute('content') || '';
    const linkHref = (rel) =>
      document.querySelector('link[rel="' + rel + '"]')?.getAttribute('href') || '';
    return {
      title: document.title,
      canonical: linkHref('canonical'),
      description: metaBy('name', 'description'),
      ogType: metaBy('property', 'og:type'),
      ogSiteName: metaBy('property', 'og:site_name'),
      ogTitle: metaBy('property', 'og:title'),
      ogDescription: metaBy('property', 'og:description'),
      ogUrl: metaBy('property', 'og:url'),
      ogImage: metaBy('property', 'og:image'),
      ogImageType: metaBy('property', 'og:image:type'),
      ogImageWidth: metaBy('property', 'og:image:width'),
      ogImageHeight: metaBy('property', 'og:image:height'),
      ogImageAlt: metaBy('property', 'og:image:alt'),
      twitterCard: metaBy('name', 'twitter:card'),
      twitterTitle: metaBy('name', 'twitter:title'),
      twitterDescription: metaBy('name', 'twitter:description'),
      twitterImage: metaBy('name', 'twitter:image'),
      twitterImageAlt: metaBy('name', 'twitter:image:alt'),
      pwaManifest: linkHref('manifest'),
      pwaAppleIcon: linkHref('apple-touch-icon'),
      pwaSvgIcon: document.querySelector('link[rel="icon"][type="image/svg+xml"]')?.getAttribute('href') || '',
      pwaIcoIcon: document.querySelector('link[rel="icon"][type="image/x-icon"]')?.getAttribute('href') || '',
    };
  })()`);

  assert.equal(head.title, 'Mnemonic Trainer');
  assert.equal(head.canonical, CANONICAL_URL);
  assert.ok(head.description.length > 20, 'meta[name="description"] must be descriptive');
  assert.equal(head.ogType, 'website');
  assert.equal(head.ogSiteName, 'Mnemonic Trainer');
  assert.equal(head.ogTitle, 'Mnemonic Trainer');
  assert.equal(head.ogDescription, head.description);
  assert.equal(head.ogUrl, CANONICAL_URL);
  assert.equal(head.ogImage, PREVIEW_IMAGE_URL);
  assert.equal(head.ogImageType, 'image/png');
  assert.equal(head.ogImageWidth, '1200');
  assert.equal(head.ogImageHeight, '630');
  assert.ok(head.ogImageAlt.length > 10, 'og:image:alt must be non-empty');
  assert.equal(head.twitterCard, 'summary_large_image');
  assert.equal(head.twitterTitle, 'Mnemonic Trainer');
  assert.equal(head.twitterDescription, head.description);
  assert.equal(head.twitterImage, PREVIEW_IMAGE_URL);
  assert.equal(head.twitterImageAlt, head.ogImageAlt);

  for (const [key, href] of [
    ['manifest', head.pwaManifest],
    ['apple-touch-icon', head.pwaAppleIcon],
    ['icon.svg', head.pwaSvgIcon],
    ['favicon.ico', head.pwaIcoIcon],
  ]) {
    assert.ok(href && !href.startsWith('/') && !href.startsWith('http'), `PWA link "${key}" must remain relative: ${href}`);
  }

  const previewUrl = new URL('og-preview.png', targetUrl).toString();
  const previewRes = await fetch(previewUrl);
  assert.equal(previewRes.status, 200, `Expected HTTP 200 for ${previewUrl}`);
  assert.match(previewRes.headers.get('content-type') || '', /image\/png/i);
  const previewBytes = Buffer.from(await previewRes.arrayBuffer());
  const previewDims = readPngDimensions(previewBytes);
  assert.deepEqual(previewDims, { width: 1200, height: 630 });

  let ngswExcluded = null;
  const ngswPath = join(docsDir, 'ngsw.json');
  if (existsSync(ngswPath)) {
    const ngsw = JSON.parse(readFileSync(ngswPath, 'utf8'));
    const allUrls = (ngsw.assetGroups || []).flatMap((g) => g.urls || []);
    const hashKeys = Object.keys(ngsw.hashTable || {});
    assert.equal(
      allUrls.some((u) => u.includes('og-preview.png')),
      false,
      `ngsw.json assetGroups must exclude og-preview.png: ${JSON.stringify(allUrls)}`
    );
    assert.equal(
      hashKeys.some((k) => k.includes('og-preview.png')),
      false,
      'ngsw.json hashTable must exclude og-preview.png'
    );
    ngswExcluded = true;
  }

  return {
    canonical: head.canonical,
    previewDims,
    previewBytes: previewBytes.length,
    ngswExcluded,
  };
}

async function sampleReviewPatterns(cdp, label) {
  const raw = await cdp.eval(`(() => {
    const grid = document.querySelector('.grid-container');
    const hit = document.querySelector('button.tile.correct-clicked');
    const miss = document.querySelector('button.tile.correct-not-clicked');
    const missOrder = miss?.querySelector('.tile-order-missed');
    const wrong = document.querySelector('button.tile.incorrect-clicked');
    if (!grid || !hit || !miss || !missOrder || !wrong) return null;
    const hitCs = getComputedStyle(hit);
    const missCs = getComputedStyle(miss);
    const missOrderCs = getComputedStyle(missOrder);
    const wrongCs = getComputedStyle(wrong);
    return {
      gridBg: getComputedStyle(grid).backgroundColor,
      hit: {
        bgImage: hitCs.backgroundImage,
        bgColor: hitCs.backgroundColor,
        color: hitCs.color,
        borderStyle: hitCs.borderTopStyle,
        borderWidth: hitCs.borderTopWidth,
      },
      miss: {
        bgImage: missCs.backgroundImage,
        bgColor: missCs.backgroundColor,
        color: missOrderCs.color,
        tileOpacity: parseFloat(missCs.opacity || '1'),
        orderOpacity: parseFloat(missOrderCs.opacity || '1'),
        borderStyle: missCs.borderTopStyle,
        borderWidth: missCs.borderTopWidth,
      },
      wrong: {
        bgImage: wrongCs.backgroundImage,
        bgColor: wrongCs.backgroundColor,
        color: wrongCs.color,
        borderStyle: wrongCs.borderTopStyle,
        borderWidth: wrongCs.borderTopWidth,
      },
    };
  })()`);

  assert.ok(raw, `${label}: missing review tiles (hit/miss/wrong) on board`);
  assert.match(raw.hit.bgImage, /radial-gradient/i, `${label} hit must render radial-gradient dots`);
  assert.equal(raw.hit.borderStyle, 'solid', `${label} hit border must be solid`);
  assert.equal(raw.hit.borderWidth, '2px', `${label} hit border must be 2px`);

  assert.equal(
    (raw.miss.bgImage.match(/repeating-linear-gradient/gi) || []).length,
    1,
    `${label} miss must render single repeating-linear-gradient stripe`
  );
  assert.equal(raw.miss.borderStyle, 'dashed', `${label} miss border must be dashed`);
  assert.equal(raw.miss.borderWidth, '2px', `${label} miss border must be 2px`);

  assert.equal(
    (raw.wrong.bgImage.match(/repeating-linear-gradient/gi) || []).length,
    2,
    `${label} wrong must render dual-layer repeating-linear-gradient crosshatch`
  );
  assert.equal(raw.wrong.borderStyle, 'solid', `${label} wrong border must be solid`);
  assert.equal(raw.wrong.borderWidth, '2px', `${label} wrong border must be 2px`);

  const gridBg = parseRgbString(raw.gridBg);
  const hitPat = extractPatternColor(raw.hit.bgImage, `${label} hit`);
  const hitBg = blendRgba(hitPat, parseRgbString(raw.hit.bgColor), hitPat.a);
  const hitCr = contrastRatio(parseRgbString(raw.hit.color), hitBg);
  assert.ok(hitCr >= 4.5, `${label} blended hit contrast was ${hitCr}:1 (< 4.5:1)`);

  const missPat = extractPatternColor(raw.miss.bgImage, `${label} miss`);
  const missTilePatterned = blendRgba(missPat, parseRgbString(raw.miss.bgColor), missPat.a);
  const missEffectiveBg = blendRgba(missTilePatterned, gridBg, raw.miss.tileOpacity);
  const missOrderComposite = blendRgba(
    blendRgba(parseRgbString(raw.miss.color), missTilePatterned, raw.miss.orderOpacity),
    gridBg,
    raw.miss.tileOpacity
  );
  const missCr = contrastRatio(missOrderComposite, missEffectiveBg);
  assert.ok(missCr >= 4.5, `${label} blended miss contrast was ${missCr}:1 (< 4.5:1)`);

  const wrongPat = extractPatternColor(raw.wrong.bgImage, `${label} wrong`);
  const wrongBg1x = blendRgba(wrongPat, parseRgbString(raw.wrong.bgColor), wrongPat.a);
  const wrongBg2x = blendRgba(wrongPat, wrongBg1x, wrongPat.a);
  const wrongCr = contrastRatio(parseRgbString(raw.wrong.color), wrongBg2x);
  assert.ok(wrongCr >= 4.5, `${label} blended 2x crosshatch wrong contrast was ${wrongCr}:1 (< 4.5:1)`);

  return {
    alphas: { hit: hitPat.a, miss: missPat.a, wrong: wrongPat.a },
    contrast: { hit: hitCr, miss: missCr, wrong: wrongCr },
  };
}

/**
 * Verifies hit, miss, and wrong review tile patterns, prefers-contrast: more boost,
 * worst-case blended WCAG contrast across light and dark themes, and light review screenshots.
 */
export async function verifyReviewTilePatterns(cdp, screenshotsDir) {
  const startedDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
  const results = {};

  try {
    for (const theme of [startedDark ? 'dark' : 'light', startedDark ? 'light' : 'dark']) {
      const currentlyDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
      if ((theme === 'dark') !== currentlyDark) {
        await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
        await sleep(350);
      }

      await cdp.send('Emulation.setEmulatedMedia', { features: [] });
      await sleep(80);
      const normal = await sampleReviewPatterns(cdp, `${theme} default`);

      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-contrast', value: 'more' }],
      });
      await sleep(100);
      const highContrast = await sampleReviewPatterns(cdp, `${theme} prefers-contrast:more`);

      for (const state of ['hit', 'miss', 'wrong']) {
        assert.ok(
          highContrast.alphas[state] > normal.alphas[state],
          `${theme} ${state} pattern alpha did not increase under prefers-contrast:more (${normal.alphas[state]} -> ${highContrast.alphas[state]})`
        );
      }

      await cdp.send('Emulation.setEmulatedMedia', { features: [] });
      await sleep(80);

      if (theme === 'light') {
        for (const vp of RESPONSIVE_VIEWPORTS) {
          await setViewport(cdp, vp.width, vp.height, vp.mobile);
          const noOverflowX = await cdp.eval(`document.documentElement.scrollWidth <= window.innerWidth`);
          assert.equal(noOverflowX, true, `over-light@${vp.key}: horizontal overflow`);
          await assertMinTouchTargets(cdp, `over-light@${vp.key}`, [
            'header button',
            '.mode-pill',
            'button.practice-toggle',
            'button.decoys-toggle',
            'button.span-test-trigger',
            'button.rules-guide-trigger',
            '.game-actions button',
          ]);
          await verifyInlineIcons(cdp, `over-light@${vp.key}`, {
            minCount: 10,
            requiredSelectors: [
              '.tile-badge-hit app-icon[data-icon="check"] svg',
              '.tile-badge-miss app-icon[data-icon="x"] svg',
            ],
            iconFreeSelectors: ['.app-title', '.stats', '.mode-pill', '.tile.correct-not-clicked'],
          });
          await assertButtonsNoWrapOrOverflow(
            cdp,
            `over-light@${vp.key}`,
            '.practice-toggle, .decoys-toggle, .span-test-trigger, .rules-guide-trigger, .game-actions button'
          );
          await cdp.screenshot(screenshotsDir, `over_light_${vp.key}.png`);
        }
        await setViewport(cdp, 430, 820, true);
      }

      results[theme] = { normal, highContrast };
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    const currentlyDark = await cdp.eval(`document.documentElement.classList.contains('dark')`);
    if (currentlyDark !== startedDark) {
      await cdp.eval(`document.querySelector('#theme-toggle-button')?.click()`);
      await sleep(350);
    }
  }

  return results;
}
