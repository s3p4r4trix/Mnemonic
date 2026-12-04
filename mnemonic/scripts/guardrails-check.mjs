#!/usr/bin/env node
/**
 * Fast, zero-dependency repository guardrails gate for Mnemonic.
 * Enforces Ink & Iris CSS token rules, documentElement theme scoping,
 * zoneless template iteration hygiene, and single-quoted TypeScript imports.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const MNEMONIC_ROOT = resolve(__dirname, '..');
const SRC_DIR = resolve(MNEMONIC_ROOT, 'src');
const MANIFEST_PATH = resolve(MNEMONIC_ROOT, 'public/manifest.webmanifest');
const INDEX_HTML_PATH = resolve(SRC_DIR, 'index.html');
const NGSW_CONFIG_PATH = resolve(MNEMONIC_ROOT, 'ngsw-config.json');
const OG_PREVIEW_PATH = resolve(MNEMONIC_ROOT, 'public/og-preview.png');
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const TARGET_EXTENSIONS = new Set(['.ts', '.html', '.scss']);

function walkSourceFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(fullPath, out);
    } else if (entry.isFile() && TARGET_EXTENSIONS.has(extname(entry.name))) {
      out.push(fullPath);
    }
  }
  return out;
}

function lineAtOffset(text, offset) {
  return text.slice(0, offset).split(/\r?\n/).length;
}

const RULES = [
  {
    id: 'no-legacy-md-sys-color',
    extensions: new Set(['.ts', '.html', '.scss']),
    patterns: [/--md-sys-color-/g],
    message: 'Use --mat-sys-* or --game-* tokens instead of legacy --md-sys-color-*.',
  },
  {
    id: 'no-body-theme-class',
    extensions: new Set(['.ts', '.html']),
    patterns: [
      /document\.body\.classList\??\.(?:add|toggle|replace)\(/g,
      /document\.body\.className\s*=[^;\n]*\b(?:light|dark)\b/g,
    ],
    message: 'Apply .light/.dark theme classes to document.documentElement, never document.body.',
  },
  {
    id: 'no-for-array-literal',
    extensions: new Set(['.html', '.ts']),
    patterns: [/@for\s*\(\s*[^;)]*\bof\s*\[/g],
    message: 'Avoid inline array literals in @for (...) to prevent NG0956 DOM teardown warnings.',
  },
  {
    id: 'single-quote-ts-imports',
    extensions: new Set(['.ts']),
    patterns: [
      /(?:^|\r?\n)[ \t]*import(?!\s*\()[\w\s{},*]*\bfrom\s+"[^"]+"/g,
      /(?:^|\r?\n)[ \t]*import\s+"[^"]+"/g,
      /(?:^|\r?\n)[ \t]*export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s+"[^"]+"/g,
    ],
    message: 'Use single quotes for TypeScript module import/export specifiers.',
  },
];

function checkPwaSubpathHygiene(violations) {
  const manifestRel = relative(MNEMONIC_ROOT, MANIFEST_PATH);
  if (!existsSync(MANIFEST_PATH)) {
    violations.push({
      file: manifestRel,
      line: 1,
      rule: 'pwa-subpath-manifest',
      message: 'Web app manifest public/manifest.webmanifest must exist.',
      snippet: '(missing file)',
    });
  } else {
    try {
      const manifestText = readFileSync(MANIFEST_PATH, 'utf8');
      const manifest = JSON.parse(manifestText);
      for (const field of ['id', 'start_url', 'scope']) {
        if (manifest[field] !== './') {
          violations.push({
            file: manifestRel,
            line: 1,
            rule: 'pwa-subpath-manifest',
            message: `Manifest "${field}" must equal "./" for subpath hosting.`,
            snippet: `"${field}": ${JSON.stringify(manifest[field])}`,
          });
        }
      }
      for (const field of ['background_color', 'theme_color']) {
        if (manifest[field] !== '#252238') {
          violations.push({
            file: manifestRel,
            line: 1,
            rule: 'pwa-dark-chrome',
            message: `Manifest "${field}" must equal "#252238" (Ink & Iris slate) for standalone PWA chrome.`,
            snippet: `"${field}": ${JSON.stringify(manifest[field])}`,
          });
        }
      }
      if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) {
        violations.push({
          file: manifestRel,
          line: 1,
          rule: 'pwa-subpath-manifest',
          message: 'Manifest must declare at least one icon with a relative src.',
          snippet: '"icons": []',
        });
      } else {
        for (const icon of manifest.icons) {
          if (
            typeof icon?.src !== 'string' ||
            icon.src.trim().length === 0 ||
            icon.src.startsWith('/')
          ) {
            violations.push({
              file: manifestRel,
              line: 1,
              rule: 'pwa-subpath-manifest',
              message: 'Manifest icon src must be non-empty and relative (no leading "/").',
              snippet: JSON.stringify(icon),
            });
          }
        }
      }
    } catch (error) {
      violations.push({
        file: manifestRel,
        line: 1,
        rule: 'pwa-subpath-manifest',
        message: 'Manifest must be valid JSON.',
        snippet: String(error),
      });
    }
  }

  const indexHtmlRel = relative(MNEMONIC_ROOT, INDEX_HTML_PATH);
  const indexText = stripHtmlComments(readFileSync(INDEX_HTML_PATH, 'utf8'));
  const indexLines = indexText.split(/\r?\n/);
  const linkPattern = /<link\b[^>]*>/gi;
  let linkMatch;
  while ((linkMatch = linkPattern.exec(indexText)) !== null) {
    const tag = linkMatch[0];
    const rel = getHtmlAttr(tag, 'rel').toLowerCase();
    if (rel !== 'manifest' && rel !== 'apple-touch-icon' && rel !== 'icon') continue;
    const href = getHtmlAttr(tag, 'href');
    if (!href || href.startsWith('/')) {
      const lineNum = lineAtOffset(indexText, linkMatch.index);
      violations.push({
        file: indexHtmlRel,
        line: lineNum,
        rule: 'pwa-subpath-links',
        message: `PWA <link rel="${rel}"> href must be relative (no leading "/").`,
        snippet: (indexLines[lineNum - 1] || '').trim(),
      });
    }
  }

  const nameMetaLists = findAllMetaEntries(indexText, 'name');
  const pwaMetaChecks = [
    {
      key: 'viewport',
      valid: (val) => /(?:^|,|\s)viewport-fit\s*=\s*cover(?:$|,|\s)/i.test(val),
      message: '<meta name="viewport"> must include viewport-fit=cover for edge-to-edge PWA rendering.',
    },
    {
      key: 'color-scheme',
      valid: (val) => {
        const tokens = val.trim().toLowerCase().split(/\s+/);
        return tokens.includes('light') && tokens.includes('dark');
      },
      message: '<meta name="color-scheme"> must include light dark to avoid light system bars.',
    },
    {
      key: 'theme-color',
      valid: (val) => /^#[0-9a-f]{3}([0-9a-f]{3}|[0-9a-f]{5})?$/i.test(val),
      message: '<meta name="theme-color"> must define a valid hex color value.',
    },
  ];
  for (const check of pwaMetaChecks) {
    const entries = nameMetaLists.get(check.key) || [];
    if (entries.length === 0) {
      violations.push({
        file: indexHtmlRel,
        line: 1,
        rule: 'pwa-dark-chrome',
        message: check.message,
        snippet: `(missing <meta name="${check.key}">)`,
      });
      continue;
    }
    for (const entry of entries) {
      if (!check.valid(entry.content)) {
        violations.push({
          file: indexHtmlRel,
          line: entry.line,
          rule: 'pwa-dark-chrome',
          message: check.message,
          snippet: entry.snippet,
        });
      }
    }
  }
}

function stripHtmlComments(htmlText) {
  return htmlText.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\r\n]/g, ' '));
}

function getHtmlAttr(tag, attrName) {
  const match = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`, 'i').exec(tag);
  return (match?.[3] ?? match?.[2] ?? match?.[1] ?? '').trim();
}

function findAllMetaEntries(htmlText, attrKey) {
  const entries = new Map();
  const metaPattern = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaPattern.exec(htmlText)) !== null) {
    const tag = match[0];
    const key = getHtmlAttr(tag, attrKey).toLowerCase();
    if (!key) continue;
    const list = entries.get(key) || [];
    list.push({
      content: getHtmlAttr(tag, 'content'),
      line: lineAtOffset(htmlText, match.index),
      snippet: tag.trim(),
    });
    entries.set(key, list);
  }
  return entries;
}

function findMetaEntries(htmlText, attrKey) {
  const entries = new Map();
  for (const [key, list] of findAllMetaEntries(stripHtmlComments(htmlText), attrKey)) {
    entries.set(key, list[list.length - 1]);
  }
  return entries;
}

function readPngHeaderSize(buf) {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_MAGIC)) return null;
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function checkWebLaunchMetadata(violations) {
  const indexHtmlRel = relative(MNEMONIC_ROOT, INDEX_HTML_PATH);
  const indexText = readFileSync(INDEX_HTML_PATH, 'utf8');
  const nameMeta = findMetaEntries(indexText, 'name');
  const propMeta = findMetaEntries(indexText, 'property');

  let canonicalEntry = null;
  const linkPattern = /<link\b[^>]*>/gi;
  let linkMatch;
  while ((linkMatch = linkPattern.exec(indexText)) !== null) {
    const tag = linkMatch[0];
    if (getHtmlAttr(tag, 'rel').toLowerCase() === 'canonical') {
      canonicalEntry = {
        href: getHtmlAttr(tag, 'href'),
        line: lineAtOffset(indexText, linkMatch.index),
        snippet: tag.trim(),
      };
      break;
    }
  }
  if (!canonicalEntry || !canonicalEntry.href.startsWith('https://')) {
    violations.push({
      file: indexHtmlRel,
      line: canonicalEntry?.line ?? 1,
      rule: 'web-launch-metadata',
      message: '<link rel="canonical"> must exist with an absolute https:// href.',
      snippet: canonicalEntry?.snippet ?? '(missing canonical link)',
    });
  }

  const requiredMeta = [
    { store: nameMeta, attr: 'name', key: 'description', httpsUrl: false },
    { store: propMeta, attr: 'property', key: 'og:type', httpsUrl: false },
    { store: propMeta, attr: 'property', key: 'og:site_name', httpsUrl: false },
    { store: propMeta, attr: 'property', key: 'og:title', httpsUrl: false },
    { store: propMeta, attr: 'property', key: 'og:description', httpsUrl: false },
    { store: propMeta, attr: 'property', key: 'og:url', httpsUrl: true },
    { store: propMeta, attr: 'property', key: 'og:image', httpsUrl: true },
    { store: propMeta, attr: 'property', key: 'og:image:type', httpsUrl: false },
    { store: propMeta, attr: 'property', key: 'og:image:width', httpsUrl: false },
    { store: propMeta, attr: 'property', key: 'og:image:height', httpsUrl: false },
    { store: propMeta, attr: 'property', key: 'og:image:alt', httpsUrl: false },
    { store: nameMeta, attr: 'name', key: 'twitter:card', httpsUrl: false },
    { store: nameMeta, attr: 'name', key: 'twitter:title', httpsUrl: false },
    { store: nameMeta, attr: 'name', key: 'twitter:description', httpsUrl: false },
    { store: nameMeta, attr: 'name', key: 'twitter:image', httpsUrl: true },
    { store: nameMeta, attr: 'name', key: 'twitter:image:alt', httpsUrl: false },
  ];

  for (const spec of requiredMeta) {
    const entry = spec.store.get(spec.key);
    const valid = Boolean(entry?.content) && (!spec.httpsUrl || entry.content.startsWith('https://'));
    if (!valid) {
      violations.push({
        file: indexHtmlRel,
        line: entry?.line ?? 1,
        rule: 'web-launch-metadata',
        message: `<meta ${spec.attr}="${spec.key}"> must have a non-empty${spec.httpsUrl ? ' https://' : ''} content value.`,
        snippet: entry?.snippet ?? `(missing ${spec.key})`,
      });
    }
  }

  const ogPreviewRel = relative(MNEMONIC_ROOT, OG_PREVIEW_PATH);
  if (!existsSync(OG_PREVIEW_PATH)) {
    violations.push({
      file: ogPreviewRel,
      line: 1,
      rule: 'web-launch-preview',
      message: 'Social preview image public/og-preview.png must exist.',
      snippet: '(missing file)',
    });
  } else {
    const pngSize = readPngHeaderSize(readFileSync(OG_PREVIEW_PATH));
    const expectedWidth = Number(propMeta.get('og:image:width')?.content || '0');
    const expectedHeight = Number(propMeta.get('og:image:height')?.content || '0');
    if (
      !pngSize ||
      pngSize.width !== 1200 ||
      pngSize.height !== 630 ||
      pngSize.width !== expectedWidth ||
      pngSize.height !== expectedHeight
    ) {
      violations.push({
        file: ogPreviewRel,
        line: 1,
        rule: 'web-launch-preview',
        message: `public/og-preview.png must be 1200x630 and match og:image dimensions (${expectedWidth}x${expectedHeight}).`,
        snippet: pngSize ? `${pngSize.width}x${pngSize.height}` : '(invalid PNG header)',
      });
    }
  }

  const ngswRel = relative(MNEMONIC_ROOT, NGSW_CONFIG_PATH);
  try {
    const ngsw = JSON.parse(readFileSync(NGSW_CONFIG_PATH, 'utf8'));
    const assetsGroup = (ngsw.assetGroups || []).find((g) => g.name === 'assets');
    const files = assetsGroup?.resources?.files || [];
    if (!Array.isArray(files) || !files.includes('!/og-preview.png')) {
      violations.push({
        file: ngswRel,
        line: 1,
        rule: 'web-launch-ngsw-exclude',
        message: 'ngsw-config.json assets group must exclude "!/og-preview.png".',
        snippet: JSON.stringify(files),
      });
    }
  } catch (error) {
    violations.push({
      file: ngswRel,
      line: 1,
      rule: 'web-launch-ngsw-exclude',
      message: 'ngsw-config.json must be valid JSON.',
      snippet: String(error),
    });
  }
}

function checkIndexCspPolicy(violations) {
  const indexHtmlRel = relative(MNEMONIC_ROOT, INDEX_HTML_PATH);
  const indexText = stripHtmlComments(readFileSync(INDEX_HTML_PATH, 'utf8'));
  const httpEquivMeta = findMetaEntries(indexText, 'http-equiv');
  const cspEntry = httpEquivMeta.get('content-security-policy');
  if (!cspEntry || !cspEntry.content) {
    violations.push({
      file: indexHtmlRel,
      line: 1,
      rule: 'csp-meta-policy',
      message: 'index.html must define a <meta http-equiv="Content-Security-Policy"> policy.',
      snippet: '(missing Content-Security-Policy meta tag)',
    });
    return;
  }

  const scriptSrcMatch = /(?:^|;)\s*script-src\s+([^;]+)/i.exec(cspEntry.content);
  if (!scriptSrcMatch) {
    violations.push({
      file: indexHtmlRel,
      line: cspEntry.line,
      rule: 'csp-meta-policy',
      message: 'Content-Security-Policy must explicitly define script-src.',
      snippet: cspEntry.snippet,
    });
    return;
  }

  const scriptSrcTokens = scriptSrcMatch[1].trim().split(/\s+/);
  if (scriptSrcTokens.includes("'unsafe-inline'") || scriptSrcTokens.includes("'unsafe-eval'")) {
    violations.push({
      file: indexHtmlRel,
      line: cspEntry.line,
      rule: 'csp-meta-policy',
      message: "CSP script-src must not allow 'unsafe-inline' or 'unsafe-eval'.",
      snippet: scriptSrcMatch[0].trim(),
    });
  }

  const inlineScriptRe = /<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = inlineScriptRe.exec(indexText)) !== null) {
    const body = match[1].replace(/\r\n?/g, '\n');
    const hash = `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;
    if (!scriptSrcTokens.includes(hash)) {
      const lineNum = lineAtOffset(indexText, match.index);
      violations.push({
        file: indexHtmlRel,
        line: lineNum,
        rule: 'csp-meta-policy',
        message: `Inline <script> hash ${hash} is missing from CSP script-src.`,
        snippet: `Expected ${hash} in script-src`,
      });
    }
  }
}

function main() {
  const files = walkSourceFiles(SRC_DIR).sort();
  const violations = [];

  for (const filePath of files) {
    const ext = extname(filePath);
    const applicableRules = RULES.filter((rule) => rule.extensions.has(ext));
    if (applicableRules.length === 0) continue;

    const text = readFileSync(filePath, 'utf8');
    const lines = text.split(/\r?\n/);
    const relPath = relative(MNEMONIC_ROOT, filePath);

    for (const rule of applicableRules) {
      for (const pattern of rule.patterns) {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
          const leadingOffset = match[0].startsWith('\n') || match[0].startsWith('\r') ? 1 : 0;
          const lineNum = lineAtOffset(text, match.index + leadingOffset);
          violations.push({
            file: relPath,
            line: lineNum,
            rule: rule.id,
            message: rule.message,
            snippet: (lines[lineNum - 1] || '').trim(),
          });
        }
      }
    }
  }

  checkPwaSubpathHygiene(violations);
  checkWebLaunchMetadata(violations);
  checkIndexCspPolicy(violations);

  if (violations.length > 0) {
    console.error(`Guardrails check failed (${violations.length} violation(s) across ${files.length} files):`);
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
      console.error(`    ${v.snippet}`);
    }
    process.exit(1);
  }

  console.log(`Guardrails check passed (${files.length} files checked, 0 violations).`);
}

main();
