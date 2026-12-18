'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const { Downloader, TEMP_DIR_NAME } = require('../src/downloader');

const BASE = '/tmp/opencode/anymous-downloader-test';
const PART_A = crypto.randomBytes(8 * 1024 * 1024);
const PART_B = crypto.randomBytes(6 * 1024 * 1024);
const TOTAL_SIZE = PART_A.length + PART_B.length;
const SHA_A = sha256(PART_A);
const SHA_B = sha256(PART_B);
const SHA_TOTAL = sha256(Buffer.concat([PART_A, PART_B]));

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function parseRange(header, length) {
  if (!header) return { start: 0, end: length - 1, partial: false };
  const match = /^bytes=(\d+)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : length - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= length) {
    return null;
  }
  return { start, end: Math.min(end, length - 1), partial: true };
}

function createServer({ throttle = false } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const name = req.url.split('/').pop();
    const data = name === 'part-00' ? PART_A : name === 'part-01' ? PART_B : null;
    if (!data) {
      res.writeHead(404);
      res.end('not found');
      return;
    }

    const range = parseRange(req.headers.range, data.length);
    if (!range) {
      res.writeHead(416, { 'Content-Range': `bytes */${data.length}` });
      res.end();
      return;
    }

    requests.push({ name, range: req.headers.range || null });
    res.writeHead(range.partial ? 206 : 200, {
      'Content-Type': 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Length': range.end - range.start + 1,
      ...(range.partial
        ? { 'Content-Range': `bytes ${range.start}-${range.end}/${data.length}` }
        : {}),
    });

    if (!throttle) {
      res.end(data.subarray(range.start, range.end + 1));
      return;
    }

    let offset = range.start;
    const timer = setInterval(() => {
      if (res.destroyed || req.destroyed) {
        clearInterval(timer);
        return;
      }
      if (offset > range.end) {
        clearInterval(timer);
        res.end();
        return;
      }
      const next = Math.min(offset + 16 * 1024, range.end + 1);
      res.write(data.subarray(offset, next));
      offset = next;
    }, 100);

    req.on('close', () => clearInterval(timer));
    res.on('error', () => clearInterval(timer));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, requests });
    });
  });
}

function config(destDir, port, chunksPerPart = 4) {
  return {
    destDir,
    isoName: 'mock.iso',
    version: 'test-1',
    totalSize: TOTAL_SIZE,
    sha256: SHA_TOTAL,
    chunksPerPart,
    maxRetries: 8,
    retryDelayMs: 50,
    progressIntervalMs: 50,
    saveIntervalMs: 100,
    parts: [
      {
        name: 'part-00',
        size: PART_A.length,
        sha256: SHA_A,
        url: `http://127.0.0.1:${port}/part-00`,
        base: 0,
      },
      {
        name: 'part-01',
        size: PART_B.length,
        sha256: SHA_B,
        url: `http://127.0.0.1:${port}/part-01`,
        base: PART_A.length,
      },
    ],
  };
}

function waitForState(downloader, wanted, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      downloader.off('update', onUpdate);
      reject(new Error(`Timeout à espera de ${wanted.join('/')}`));
    }, timeoutMs);

    const onUpdate = (event) => {
      if (event.type === 'state' && wanted.includes(event.state)) {
        clearTimeout(timer);
        downloader.off('update', onUpdate);
        resolve(event);
      }
    };

    downloader.on('update', onUpdate);
  });
}

function removeDir(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

async function testHappyPath(port) {
  const dest = path.join(BASE, 'happy');
  removeDir(dest);
  fs.mkdirSync(dest, { recursive: true });

  const downloader = new Downloader(config(dest, port));
  const done = waitForState(downloader, ['success', 'error']);
  const start = await downloader.start();
  assert.equal(start.ok, true);

  const state = await done;
  assert.equal(state.state, 'success', state.message);

  const finalPath = path.join(dest, 'mock.iso');
  assert.equal(fs.existsSync(finalPath), true);
  assert.equal(sha256(fs.readFileSync(finalPath)), SHA_TOTAL);
  assert.equal(fs.existsSync(path.join(dest, TEMP_DIR_NAME)), false);
  assert.equal(fs.existsSync(`${finalPath}.part`), false);
  console.log('ok 1/5 — transferência completa, junção e SHA-256');
}

async function testExistingFile(port) {
  const dest = path.join(BASE, 'exists');
  removeDir(dest);
  fs.mkdirSync(dest, { recursive: true });

  const finalPath = path.join(dest, 'mock.iso');
  fs.writeFileSync(finalPath, 'nao apagar');

  const downloader = new Downloader(config(dest, port));
  const done = waitForState(downloader, ['exists', 'error']);
  const start = await downloader.start();
  assert.equal(start.ok, true);

  const state = await done;
  assert.equal(state.state, 'exists', state.message);
  assert.equal(fs.readFileSync(finalPath, 'utf8'), 'nao apagar');
  assert.equal(fs.existsSync(path.join(dest, TEMP_DIR_NAME)), false);
  console.log('ok 2/5 — nunca sobrescreve uma ISO já existente');
}

async function testResume(port, requests) {
  const dest = path.join(BASE, 'resume');
  removeDir(dest);
  fs.mkdirSync(path.join(dest, TEMP_DIR_NAME), { recursive: true });

  const firstChunk = path.join(
    dest,
    TEMP_DIR_NAME,
    'part-00.chunk-00',
  );
  fs.writeFileSync(firstChunk, PART_A.subarray(0, 100000));

  const before = requests.length;
  const downloader = new Downloader(config(dest, port));
  const done = waitForState(downloader, ['success', 'error']);
  const start = await downloader.start();
  assert.equal(start.ok, true);

  const state = await done;
  assert.equal(state.state, 'success', state.message);

  const resumed = requests
    .slice(before)
    .some((request) => request.range === 'bytes=100000-2097151');
  assert.equal(resumed, true, 'devia retomar a faixa a partir do byte 100000');

  const finalPath = path.join(dest, 'mock.iso');
  assert.equal(sha256(fs.readFileSync(finalPath)), SHA_TOTAL);
  console.log('ok 3/5 — retoma a partir de um fragmento parcial');
}

async function testPauseResume() {
  const { server, port } = await createServer({ throttle: true });
  const dest = path.join(BASE, 'pause');
  removeDir(dest);
  fs.mkdirSync(dest, { recursive: true });

  try {
    const downloader = new Downloader(config(dest, port));
    const pausedPromise = waitForState(downloader, ['paused', 'error']);
    await downloader.start();
    await new Promise((resolve) => setTimeout(resolve, 500));
    downloader.pause();

    const paused = await pausedPromise;
    assert.equal(paused.state, 'paused', paused.message);

    const done = waitForState(downloader, ['success', 'error']);
    await downloader.start();
    const state = await done;
    assert.equal(state.state, 'success', state.message);

    const finalPath = path.join(dest, 'mock.iso');
    assert.equal(sha256(fs.readFileSync(finalPath)), SHA_TOTAL);
    console.log('ok 4/5 — pausa e retoma sem perder progresso');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function createCutServer() {
  const server = http.createServer((req, res) => {
    const name = req.url.split('/').pop();
    const data = name === 'part-00' ? PART_A : name === 'part-01' ? PART_B : null;
    if (!data) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const range = parseRange(req.headers.range, data.length);
    if (!range) {
      res.writeHead(416, { 'Content-Range': `bytes */${data.length}` });
      res.end();
      return;
    }
    res.writeHead(range.partial ? 206 : 200, {
      'Content-Type': 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Length': range.end - range.start + 1,
      ...(range.partial
        ? { 'Content-Range': `bytes ${range.start}-${range.end}/${data.length}` }
        : {}),
    });
    const cut = Math.min(range.end + 1, range.start + 256 * 1024);
    res.write(data.subarray(range.start, cut));
    setTimeout(() => res.destroy(), 5);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function testCutRetry() {
  const { server, port } = await createCutServer();
  const dest = path.join(BASE, 'cut');
  removeDir(dest);
  fs.mkdirSync(dest, { recursive: true });

  try {
    const cfg = config(dest, port);
    cfg.maxRetries = 2;
    cfg.retryDelayMs = 10;
    const downloader = new Downloader(cfg);
    const done = waitForState(downloader, ['success', 'error']);
    const start = await downloader.start();
    assert.equal(start.ok, true);

    const state = await done;
    assert.equal(state.state, 'success', state.message);
    assert.equal(sha256(fs.readFileSync(path.join(dest, 'mock.iso'))), SHA_TOTAL);
    console.log('ok 5/5 — retoma depressa após cortes frequentes com progresso');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  removeDir(BASE);
  fs.mkdirSync(BASE, { recursive: true });

  const { server, port, requests } = await createServer();
  try {
    await testHappyPath(port);
    await testExistingFile(port);
    await testResume(port, requests);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  await testPauseResume();
  await testCutRetry();

  removeDir(BASE);
  console.log('\nTodos os testes passaram.');
}

main().catch((error) => {
  console.error('FALHOU:', error);
  removeDir(BASE);
  process.exit(1);
});
