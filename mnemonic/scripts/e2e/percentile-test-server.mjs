import { createServer } from 'node:http';
import { handleRequest } from '../../../worker/src/worker.ts';
import { MemoryD1Database } from '../../../worker/test/memory-d1.ts';

const db = new MemoryD1Database();
const env = {
  DB: db,
  ALLOWED_ORIGINS: 'https://s3p4r4trix.github.io',
  ALLOW_LOCALHOST_ORIGINS: 'true',
  RATE_LIMIT_SALT: 'e2e-test-salt',
};

function todayLocalKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Seed 12 baseline runs across ranked Classic, today's Daily Challenge, and Span Test
db.seedBucket('ranked', 'classic', 'all', 0, 4);
db.seedBucket('ranked', 'classic', 'all', 5, 4);
db.seedBucket('ranked', 'classic', 'all', 10, 2);
db.seedBucket('ranked', 'classic', 'all', 15, 2);

db.seedBucket('daily', 'classic', todayLocalKey(), 0, 4);
db.seedBucket('daily', 'classic', todayLocalKey(), 5, 4);
db.seedBucket('daily', 'classic', todayLocalKey(), 15, 2);

db.seedBucket('span-test', 'strict', 'all', 35, 3);
db.seedBucket('span-test', 'strict', 'all', 45, 4);
db.seedBucket('span-test', 'strict', 'all', 55, 3);

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const rawBody = Buffer.concat(chunks);
  const url = `http://${req.headers.host || '127.0.0.1'}${req.url || '/'}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }

  const method = req.method || 'GET';
  const webReq = new Request(url, {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' || method === 'OPTIONS' ? undefined : rawBody,
  });

  const webRes = await handleRequest(webReq, env);
  const resHeaders = {};
  webRes.headers.forEach((value, key) => {
    resHeaders[key] = value;
  });
  res.writeHead(webRes.status, resHeaders);
  const outBuf = Buffer.from(await webRes.arrayBuffer());
  res.end(outBuf);
});

server.listen(0, '127.0.0.1', () => {
  const addr = server.address();
  process.stdout.write(`READY http://127.0.0.1:${addr.port}\n`);
});

function shutdown() {
  server.closeAllConnections?.();
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
