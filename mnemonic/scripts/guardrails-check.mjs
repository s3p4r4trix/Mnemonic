#!/usr/bin/env node
/**
 * Fast, zero-dependency repository guardrails gate for Mnemonic.
 * Enforces Ink & Iris CSS token rules, documentElement theme scoping,
 * zoneless template iteration hygiene, and single-quoted TypeScript imports.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const MNEMONIC_ROOT = resolve(__dirname, '..');
const SRC_DIR = resolve(MNEMONIC_ROOT, 'src');
const MANIFEST_PATH = resolve(MNEMONIC_ROOT, 'public/manifest.webmanifest');
const INDEX_HTML_PATH = resolve(SRC_DIR, 'index.html');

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
  const indexText = readFileSync(INDEX_HTML_PATH, 'utf8');
  const indexLines = indexText.split(/\r?\n/);
  const linkPattern = /<link\b[^>]*>/gi;
  let linkMatch;
  while ((linkMatch = linkPattern.exec(indexText)) !== null) {
    const tag = linkMatch[0];
    const relMatch = /\brel=["']([^"']+)["']/i.exec(tag);
    const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(tag);
    const rel = relMatch?.[1]?.toLowerCase() || '';
    if (rel !== 'manifest' && rel !== 'apple-touch-icon' && rel !== 'icon') continue;
    const href = hrefMatch?.[1] || '';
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
