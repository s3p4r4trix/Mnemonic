#!/usr/bin/env node
/**
 * Project-local verification driver for Mnemonic (Node 22 + CDP, zero extra deps).
 *
 * Subcommands:
 *   launch [--artifacts-dir <dir>] [--url <url>]
 *   doctor --run <id>
 *   click --run <id> --selector <css>
 *   click-role --run <id> --role <role> --name <name>
 *   wait-message --run <id> --text <substr> [--timeout <ms>]
 *   record-sequence --run <id> --trigger <js> [--length <n>] [--wait-for <substr>]
 *   eval --run <id> --expr <js>
 *   snapshot --run <id> --out <relpath>
 *   screenshot --run <id> --out <relpath>
 *   stop --run <id>
 */
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CdpClient,
  clearAndTrigger,
  findChromeBinary,
  installSequenceRecorder,
  pickFreePort,
  sleep,
  startStaticServer,
  waitAndReadSequence,
  waitForCdp,
  waitForHttp,
  waitForMessage,
} from '../../../../mnemonic/scripts/e2e/cdp.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = resolve(__dirname, '../../../..');
const DOCS_DIR = resolve(REPO_ROOT, 'docs');
const SESSION_BASE = '/tmp';

function sessionDir(runId) {
  return join(SESSION_BASE, `mnemonic-verify-${runId}`);
}

function sessionFile(runId) {
  return join(sessionDir(runId), 'session.json');
}

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    }
  }
  return flags;
}

function readSession(runId) {
  if (!runId) throw new Error('Missing --run <id>');
  const path = sessionFile(runId);
  if (!existsSync(path)) {
    throw new Error(`No active verification session for run "${runId}" at ${path}`);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function withCdp(session, fn) {
  const ws = new WebSocket(session.wsUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    ws.addEventListener('open', resolveOpen);
    ws.addEventListener('error', rejectOpen);
  });
  const cdp = new CdpClient(ws);
  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    return await fn(cdp);
  } finally {
    ws.close();
  }
}

async function cmdServe(flags) {
  const runId = flags.run;
  const dir = sessionDir(runId);
  const userDataDir = join(dir, 'chrome-profile');
  mkdirSync(userDataDir, { recursive: true });

  const artifactsDir = resolve(flags['artifacts-dir'] || join(REPO_ROOT, 'artifacts', 'verify', runId));
  mkdirSync(artifactsDir, { recursive: true });

  let staticServer = null;
  let targetUrl = flags.url || null;
  if (!targetUrl) {
    const started = await startStaticServer(DOCS_DIR);
    staticServer = started.server;
    targetUrl = started.url;
  }

  await waitForHttp(targetUrl);
  const debugPort = await pickFreePort();
  const chromeBin = findChromeBinary();
  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${debugPort}`,
      '--window-size=430,820',
      targetUrl,
    ],
    { stdio: 'ignore', detached: true }
  );

  const wsUrl = await waitForCdp(debugPort);
  const ws = new WebSocket(wsUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    ws.addEventListener('open', resolveOpen);
    ws.addEventListener('error', rejectOpen);
  });
  const cdp = new CdpClient(ws);
  await cdp.send('Runtime.enable');
  for (let i = 0; i < 40; i++) {
    const ready = await cdp.eval(`Boolean(document.querySelector('h1'))`);
    if (ready) break;
    await sleep(150);
  }
  ws.close();

  const indexPath = join(DOCS_DIR, 'index.html');
  const docsBuiltAt = existsSync(indexPath) ? statSync(indexPath).mtime.toISOString() : null;

  const session = {
    runId,
    hostPid: process.pid,
    chromePid: chrome.pid,
    url: targetUrl,
    debugPort,
    wsUrl,
    userDataDir,
    artifactsDir,
    docsBuiltAt,
    startedAt: new Date().toISOString(),
  };
  writeFileSync(sessionFile(runId), JSON.stringify(session, null, 2));

  const shutdown = () => {
    try {
      if (chrome.pid && isPidAlive(chrome.pid)) {
        try {
          process.kill(-chrome.pid, 'SIGKILL');
        } catch {
          chrome.kill('SIGKILL');
        }
      }
    } catch {}
    try {
      staticServer?.close();
    } catch {}
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  // Keep event loop alive until SIGTERM/SIGINT
  setInterval(() => {}, 60_000);
}

async function cmdLaunch(flags) {
  const runId = flags.run || `${Date.now().toString(36)}-${process.pid}`;
  const dir = sessionDir(runId);
  mkdirSync(dir, { recursive: true });
  const logPath = join(dir, 'host.log');
  const logFd = openSync(logPath, 'a');

  const serveArgs = [fileURLToPath(import.meta.url), '_serve', '--run', runId];
  if (flags['artifacts-dir']) serveArgs.push('--artifacts-dir', resolve(flags['artifacts-dir']));
  if (flags.url) serveArgs.push('--url', flags.url);

  const child = spawn(process.execPath, serveArgs, {
    detached: true,
    stdio: ['ignore', logFd, logFd],
  });
  child.unref();

  const start = Date.now();
  while (Date.now() - start < 20000) {
    if (existsSync(sessionFile(runId))) {
      const session = readSession(runId);
      console.log(JSON.stringify(session, null, 2));
      return;
    }
    if (!isPidAlive(child.pid)) {
      const log = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
      throw new Error(`Launch failed:\n${log}`);
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for verification session ${runId}`);
}

async function cmdDoctor(flags) {
  const session = readSession(flags.run);
  const hostAlive = isPidAlive(session.hostPid);
  const chromeAlive = isPidAlive(session.chromePid);
  if (!hostAlive || !chromeAlive) {
    throw new Error(`Process check failed (hostAlive=${hostAlive}, chromeAlive=${chromeAlive})`);
  }

  const res = await fetch(session.url);
  if (!res.ok) {
    throw new Error(`App URL ${session.url} returned HTTP ${res.status}`);
  }

  const cdpRes = await fetch(`http://127.0.0.1:${session.debugPort}/json/list`);
  const targets = await cdpRes.json();
  const matching = targets.find((t) => t.webSocketDebuggerUrl === session.wsUrl);
  if (!matching) {
    throw new Error(`CDP target ${session.wsUrl} not found on port ${session.debugPort}`);
  }

  const pageCheck = await withCdp(session, async (cdp) => {
    return cdp.eval(`(() => ({
      title: document.querySelector('h1')?.textContent?.trim() || null,
      theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
      url: location.href,
    }))()`);
  });

  if (pageCheck.title !== 'Mnemonic Trainer') {
    throw new Error(`Unexpected H1 "${pageCheck.title}" (expected "Mnemonic Trainer")`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        runId: session.runId,
        url: session.url,
        hostPid: session.hostPid,
        chromePid: session.chromePid,
        artifactsDir: session.artifactsDir,
        docsBuiltAt: session.docsBuiltAt,
        page: pageCheck,
      },
      null,
      2
    )
  );
}

async function cmdClick(flags) {
  const session = readSession(flags.run);
  if (!flags.selector) throw new Error('Missing --selector');
  const clicked = await withCdp(session, async (cdp) => {
    return cdp.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(flags.selector)});
      if (!el) return null;
      el.click();
      return { tag: el.tagName.toLowerCase(), text: el.textContent?.trim() || '' };
    })()`);
  });
  if (!clicked) throw new Error(`Selector not found: ${flags.selector}`);
  console.log(JSON.stringify(clicked));
}

async function cmdClickRole(flags) {
  const session = readSession(flags.run);
  if (!flags.role || !flags.name) throw new Error('Missing --role or --name');
  const clicked = await withCdp(session, async (cdp) => {
    return cdp.eval(`(() => {
      const role = ${JSON.stringify(flags.role)};
      const name = ${JSON.stringify(flags.name)};
      const roleSelector = role === 'button' ? 'button, [role="button"]' : '[role="' + role + '"]';
      const candidates = [...document.querySelectorAll(roleSelector)];
      const match = candidates.find((el) => {
        const label = (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim();
        return label === name || label.includes(name);
      });
      if (!match) return null;
      match.click();
      return {
        tag: match.tagName.toLowerCase(),
        label: (match.getAttribute('aria-label') || match.textContent || '').replace(/\\s+/g, ' ').trim(),
      };
    })()`);
  });
  if (!clicked) throw new Error(`Element not found for role="${flags.role}" name="${flags.name}"`);
  console.log(JSON.stringify(clicked));
}

async function cmdWaitMessage(flags) {
  const session = readSession(flags.run);
  if (!flags.text) throw new Error('Missing --text');
  const timeoutMs = flags.timeout ? Number(flags.timeout) : 15000;
  const msg = await withCdp(session, async (cdp) => waitForMessage(cdp, flags.text, timeoutMs));
  console.log(JSON.stringify({ message: msg }));
}

async function cmdRecordSequence(flags) {
  const session = readSession(flags.run);
  if (!flags.trigger) throw new Error('Missing --trigger');
  const expectedLength = flags.length !== undefined ? Number(flags.length) : null;
  const waitFor = flags['wait-for'] ?? 'Your turn';
  const seq = await withCdp(session, async (cdp) => {
    await installSequenceRecorder(cdp);
    await clearAndTrigger(cdp, flags.trigger);
    return waitAndReadSequence(cdp, expectedLength, { waitFor, label: 'verify' });
  });
  console.log(JSON.stringify({ sequence: seq }));
}

async function cmdEval(flags) {
  const session = readSession(flags.run);
  if (!flags.expr) throw new Error('Missing --expr');
  const value = await withCdp(session, async (cdp) => cdp.eval(flags.expr));
  console.log(JSON.stringify({ value }, null, 2));
}

async function cmdSnapshot(flags) {
  const session = readSession(flags.run);
  if (!flags.out) throw new Error('Missing --out');
  const outPath = resolve(session.artifactsDir, flags.out);
  mkdirSync(dirname(outPath), { recursive: true });
  const lines = await withCdp(session, async (cdp) => {
    await cdp.send('Accessibility.enable');
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    return nodes
      .filter((n) => !n.ignored && n.role?.value && n.role.value !== 'InlineTextBox' && n.role.value !== 'StaticText')
      .map((n) => {
        const role = n.role.value;
        const name = n.name?.value ? ` "${n.name.value}"` : '';
        return `- ${role}${name}`;
      });
  });
  writeFileSync(outPath, `${lines.join('\n')}\n`);
  console.log(JSON.stringify({ path: outPath, lines: lines.length }));
}

async function cmdScreenshot(flags) {
  const session = readSession(flags.run);
  if (!flags.out) throw new Error('Missing --out');
  const outPath = resolve(session.artifactsDir, flags.out);
  mkdirSync(dirname(outPath), { recursive: true });
  await withCdp(session, async (cdp) => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(outPath, Buffer.from(data, 'base64'));
  });
  console.log(JSON.stringify({ path: outPath }));
}

async function cmdStop(flags) {
  const session = readSession(flags.run);
  if (isPidAlive(session.hostPid)) {
    process.kill(session.hostPid, 'SIGTERM');
  }
  const start = Date.now();
  while (Date.now() - start < 5000 && existsSync(sessionFile(flags.run))) {
    await sleep(100);
  }
  if (isPidAlive(session.chromePid)) {
    try {
      process.kill(session.chromePid, 'SIGKILL');
    } catch {}
  }
  if (isPidAlive(session.hostPid)) {
    try {
      process.kill(session.hostPid, 'SIGKILL');
    } catch {}
  }
  rmSync(sessionDir(flags.run), { recursive: true, force: true });
  console.log(
    JSON.stringify({
      stopped: true,
      runId: session.runId,
      artifactsPreservedAt: session.artifactsDir,
    })
  );
}

const [cmd, ...rest] = process.argv.slice(2);
const flags = parseFlags(rest);

const handlers = {
  _serve: cmdServe,
  launch: cmdLaunch,
  doctor: cmdDoctor,
  click: cmdClick,
  'click-role': cmdClickRole,
  'wait-message': cmdWaitMessage,
  'record-sequence': cmdRecordSequence,
  eval: cmdEval,
  snapshot: cmdSnapshot,
  screenshot: cmdScreenshot,
  stop: cmdStop,
};

if (!cmd || !handlers[cmd]) {
  console.error(`Usage: control-mnemonic.mjs <${Object.keys(handlers).filter((k) => k !== '_serve').join('|')}> [flags]`);
  process.exit(2);
}

await handlers[cmd](flags);
