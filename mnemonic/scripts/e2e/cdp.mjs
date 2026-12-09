import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseArgs(argv) {
  let url = null;
  let screenshotsDir = null;
  let groups = null;
  let workers = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--url') {
      if (!argv[i + 1]) throw new Error('Missing value for --url');
      url = argv[++i];
    } else if (arg === '--screenshots-dir') {
      if (!argv[i + 1]) throw new Error('Missing value for --screenshots-dir');
      screenshotsDir = argv[++i];
    } else if (arg === '--groups') {
      if (argv[i + 1] === undefined) throw new Error('Missing value for --groups');
      groups = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (groups.length === 0) {
        throw new Error('--groups must specify at least one group name');
      }
    } else if (arg === '--workers') {
      if (argv[i + 1] === undefined) throw new Error('Missing value for --workers');
      const raw = argv[++i];
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`Invalid --workers value "${raw}" (expected a positive integer)`);
      }
      workers = parsed;
    }
  }
  return { url, screenshotsDir, groups, workers };
}

export function findChromeBinary() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const candidates = [
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
  ];
  for (const bin of candidates) {
    if (spawnSync('which', [bin], { stdio: 'ignore' }).status === 0) {
      return bin;
    }
  }
  return candidates[0];
}

export function startStaticServer(rootDir, options = {}) {
  const { mountPath = '/', getOverride = null } = options;
  const normalizedMount = mountPath === '/' ? '/' : `/${mountPath.replace(/^\/+|\/+$/g, '')}/`;
  if (!existsSync(join(rootDir, 'index.html'))) {
    throw new Error(`Built app not found at ${rootDir}. Run "npm run build" first or pass --url.`);
  }
  return new Promise((resolveServer, reject) => {
    const server = createServer((req, res) => {
      const cleanPath = (req.url || '/').split('?')[0];
      let relPath;
      if (normalizedMount !== '/') {
        if (!cleanPath.startsWith(normalizedMount)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const subPath = cleanPath.slice(normalizedMount.length);
        relPath = subPath === '' ? 'index.html' : subPath;
      } else {
        relPath = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
      }

      if (getOverride) {
        const override = getOverride(relPath, req);
        if (override) {
          res.writeHead(override.status ?? 200, {
            'Content-Type': override.contentType,
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          });
          res.end(override.body);
          return;
        }
      }

      const resolvedRoot = resolve(rootDir);
      const rootPrefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
      const fullPath = resolve(resolvedRoot, relPath);
      if (!fullPath.startsWith(rootPrefix) || !existsSync(fullPath) || !statSync(fullPath).isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = extname(fullPath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(readFileSync(fullPath));
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolveServer({ server, url: `http://127.0.0.1:${addr.port}${normalizedMount}` });
    });
  });
}

export async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

export async function waitForCdp(port, timeoutMs = 30000, chrome = null) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (chrome && (chrome.exitCode !== null || chrome.signalCode !== null)) {
      throw new Error(
        `Chrome exited before opening CDP on port ${port} (code=${chrome.exitCode}, signal=${chrome.signalCode})`
      );
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error(`Chrome DevTools Protocol did not open on port ${port}`);
}

export async function pickFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolvePort(port));
    });
  });
}

export class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.networkRequests = [];
    this.failedRequests = [];
    this.requestsById = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(msg.params.exceptionDetails.text);
      } else if (msg.method === 'Network.requestWillBeSent') {
        const url = msg.params.request?.url || '';
        this.networkRequests.push(url);
        this.requestsById.set(msg.params.requestId, url);
      } else if (msg.method === 'Network.responseReceived') {
        const status = msg.params.response?.status ?? 0;
        const url = msg.params.response?.url || this.requestsById.get(msg.params.requestId) || '';
        if (status >= 400) {
          this.failedRequests.push({ url, status });
        }
      } else if (msg.method === 'Network.loadingFailed') {
        const url = this.requestsById.get(msg.params.requestId) || '';
        this.failedRequests.push({
          url,
          errorText: msg.params.errorText || 'loadingFailed',
        });
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, { userGesture = false } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime evaluation error');
    }
    return res.result.value;
  }

  async screenshot(dir, filename) {
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(dir, filename), Buffer.from(data, 'base64'));
  }
}

export async function waitForMessage(cdp, expectedSubstring, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const msg = await cdp.eval(`document.querySelector('.message')?.textContent?.trim() || ''`);
    if (msg.includes(expectedSubstring)) return msg;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for status message containing "${expectedSubstring}"`);
}

export function signalProcessTree(child, signal) {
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

export async function removeTempDir(dirPath) {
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

/**
 * Launches headless Chrome with an isolated user-data-dir, connects CDP, and cleans up on exit.
 */
export async function withIsolatedChrome(
  targetUrl,
  fn,
  { windowSize = '430,820', readySelector = 'h1', profilePrefix = 'mnemonic-e2e-', appMode = false } = {}
) {
  const chromeBin = findChromeBinary();
  const userDataDir = mkdtempSync(join(tmpdir(), profilePrefix));
  let chrome = null;
  let ws = null;
  let cdp = null;

  try {
    let wsUrl = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const debugPort = await pickFreePort();
      let launchError = null;
      chrome = spawn(
        chromeBin,
        [
          '--headless=new',
          '--no-sandbox',
          '--disable-gpu',
          `--user-data-dir=${userDataDir}`,
          `--remote-debugging-port=${debugPort}`,
          `--window-size=${windowSize}`,
          appMode ? `--app=${targetUrl}` : targetUrl,
        ],
        { stdio: 'ignore', detached: process.platform !== 'win32' }
      );
      chrome.on('error', (err) => {
        launchError = err;
      });
      if (launchError) throw launchError;

      try {
        wsUrl = await waitForCdp(debugPort, 30000, chrome);
        if (launchError) throw launchError;
        break;
      } catch (err) {
        signalProcessTree(chrome, 'SIGKILL');
        chrome = null;
        if (attempt === 2) throw err;
        await removeTempDir(userDataDir);
        mkdirSync(userDataDir, { recursive: true });
        await sleep(300);
      }
    }

    ws = new WebSocket(wsUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      ws.addEventListener('open', resolveOpen);
      ws.addEventListener('error', rejectOpen);
    });

    cdp = new CdpClient(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 430,
      height: 820,
      deviceScaleFactor: 2,
      mobile: true,
    });

    if (readySelector) {
      for (let i = 0; i < 40; i++) {
        try {
          if (await cdp.eval(`Boolean(document.querySelector(${JSON.stringify(readySelector)}))`)) {
            break;
          }
        } catch {
          // Ignore transient execution context setup during initial load
        }
        await sleep(100);
      }
    }

    return await fn(cdp);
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
    await removeTempDir(userDataDir);
  }
}

export async function setViewport(cdp, width, height, mobile) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile,
  });
  await cdp.eval(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
}

/**
 * Reloads the page without cache and waits until the new document renders readySelector.
 */
export async function reloadAndWait(cdp, readySelector, timeoutMs = 6000) {
  await cdp.eval(`window.__reloadSentinel = true`);
  await cdp.send('Page.reload', { ignoreCache: true });
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const ready = await cdp.eval(
        `!window.__reloadSentinel && Boolean(document.querySelector(${JSON.stringify(readySelector)}))`
      );
      if (ready) return;
    } catch {
      // Ignore transient execution-context destruction during reload navigation
    }
    await sleep(150);
  }
  throw new Error(`Timed out reloading page waiting for "${readySelector}"`);
}

/**
 * Installs a single MutationObserver recording lit tile IDs during sequential playback.
 */
export async function installSequenceRecorder(cdp, { trackMaxSimultaneous = false } = {}) {
  await cdp.eval(`(() => {
    window.__recordedSeq = [];
    window.__recordedFeatureSeq = [];
    window.__recordedDecoys = [];
    window.__recordedTimeline = [];
    window.__maxSimultaneousLit = 0;
    window.__prevLit = [];
    window.__seqObs?.disconnect();
    window.__seqObs = new MutationObserver(() => {
      const litBtns = [...document.querySelectorAll('button.tile.lit')];
      const lit = litBtns.map((b) => Number(b.dataset.tileId));
      ${trackMaxSimultaneous ? 'if (lit.length > window.__maxSimultaneousLit) window.__maxSimultaneousLit = lit.length;' : ''}
      // A single newly lit tile is the next step: either a lone flash or Dual-Feature's build-up board
      const prevLit = window.__prevLit || [];
      const newLit = lit.filter((id) => !prevLit.includes(id));
      window.__prevLit = lit;
      if (newLit.length === 1) {
        const stepId = newLit[0];
        const stepBtn = litBtns.find((b) => Number(b.dataset.tileId) === stepId);
        if (window.__recordedSeq[window.__recordedSeq.length - 1] !== stepId) {
          window.__recordedSeq.push(stepId);
        }
        const feature = stepBtn?.getAttribute('data-feature') || null;
        const lastFeat = window.__recordedFeatureSeq[window.__recordedFeatureSeq.length - 1];
        if (!lastFeat || lastFeat.id !== stepId) {
          window.__recordedFeatureSeq.push({ id: stepId, feature });
        }
        const last = window.__recordedTimeline[window.__recordedTimeline.length - 1];
        if (!last || last.kind !== 'target' || last.id !== stepId) {
          window.__recordedTimeline.push({ kind: 'target', id: stepId });
        }
      }
      const decoys = [...document.querySelectorAll('button.tile.decoy')].map((b) => Number(b.dataset.tileId));
      if (decoys.length === 1 && window.__recordedDecoys[window.__recordedDecoys.length - 1] !== decoys[0]) {
        window.__recordedDecoys.push(decoys[0]);
      }
      if (decoys.length === 1) {
        const last = window.__recordedTimeline[window.__recordedTimeline.length - 1];
        if (!last || last.kind !== 'decoy' || last.id !== decoys[0]) {
          window.__recordedTimeline.push({ kind: 'decoy', id: decoys[0] });
        }
      }
    });
    window.__seqObs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'data-feature'] });
  })()`);
}

export async function disconnectSequenceRecorder(cdp) {
  return cdp.eval(`(() => {
    window.__seqObs?.disconnect();
    return window.__maxSimultaneousLit ?? 0;
  })()`);
}

/**
 * Clears the sequence buffer before executing triggerExpr so early flashes are never dropped.
 */
export async function clearAndTrigger(cdp, triggerExpr) {
  await cdp.eval(`(() => {
    window.__recordedSeq = [];
    window.__recordedFeatureSeq = [];
    window.__recordedDecoys = [];
    window.__recordedTimeline = [];
    ${triggerExpr}
  })()`);
}

export async function readRecordedFeatureSequence(cdp) {
  return cdp.eval(`(() => {
    const captured = [...(window.__recordedFeatureSeq || [])];
    window.__recordedFeatureSeq = [];
    return captured;
  })()`);
}

export async function readRecordedDecoys(cdp) {
  return cdp.eval(`(() => {
    const captured = [...(window.__recordedDecoys || [])];
    window.__recordedDecoys = [];
    return captured;
  })()`);
}

export async function readRecordedTimeline(cdp) {
  return cdp.eval(`(() => {
    const captured = [...(window.__recordedTimeline || [])];
    window.__recordedTimeline = [];
    return captured;
  })()`);
}

export async function waitAndReadSequence(
  cdp,
  expectedLength = null,
  { waitFor = 'Your turn', label = 'sequence' } = {}
) {
  if (waitFor) {
    await waitForMessage(cdp, waitFor);
  }
  const seq = await cdp.eval(`(() => {
    const captured = [...(window.__recordedSeq || [])];
    window.__recordedSeq = [];
    return captured;
  })()`);
  if (expectedLength !== null && expectedLength !== undefined) {
    assert.equal(
      seq.length,
      expectedLength,
      `${label}: expected ${expectedLength} flashed tiles, got ${JSON.stringify(seq)}`
    );
  }
  return seq;
}

export async function triggerAndCaptureSequence(
  cdp,
  triggerExpr,
  expectedLength = null,
  { waitFor = 'Your turn', label = 'sequence', afterTrigger } = {}
) {
  await clearAndTrigger(cdp, triggerExpr);
  if (afterTrigger) {
    await afterTrigger();
  }
  return waitAndReadSequence(cdp, expectedLength, { waitFor, label });
}

/**
 * Dismisses ModeBriefingDialogComponent (marking "Don't show again") if open.
 * Polls until either #briefing-start-button mounts or gameplay advances to Memorize / Your turn
 * so already-dismissed briefings skip the wait without fixed-sleep races.
 */
export async function dismissBriefingIfOpen(cdp, { waitForOpen = false, waitForMemorize = false } = {}) {
  for (let i = 0; i < 20; i++) {
    const state = await cdp.eval(`(() => ({
      hasBriefing: Boolean(document.querySelector('#briefing-start-button')),
      message: document.querySelector('.message')?.textContent?.trim() || '',
    }))()`);
    if (state.hasBriefing) break;
    if (!waitForOpen && (state.message.includes('Memorize') || state.message.includes('Your turn'))) {
      break;
    }
    await sleep(80);
  }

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

  if (waitForMemorize) {
    await waitForMessage(cdp, 'Memorize');
  }
}
