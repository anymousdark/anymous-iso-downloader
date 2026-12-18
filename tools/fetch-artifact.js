'use strict';

// Utilitário de desenvolvimento: transfere um ficheiro grande em faixas
// paralelas, com retoma e verificação SHA-256, usando o motor da app.
//
// Uso:
//   node tools/fetch-artifact.js <destino> <nome> <bytes> <sha256> <url> [faixas]

const path = require('node:path');
const { Downloader } = require('../src/downloader');

const [destDir, name, sizeArg, sha256, url, chunksArg] = process.argv.slice(2);

if (!destDir || !name || !sizeArg || !sha256 || !url) {
  console.error(
    'uso: node tools/fetch-artifact.js <destino> <nome> <bytes> <sha256> <url> [faixas]',
  );
  process.exit(2);
}

const size = Number(sizeArg);
const chunksPerPart = Number(chunksArg || 8);

if (!Number.isSafeInteger(size) || size <= 0) {
  console.error('tamanho inválido');
  process.exit(2);
}
if (!Number.isSafeInteger(chunksPerPart) || chunksPerPart < 1 || chunksPerPart > 32) {
  console.error('número de faixas inválido (1-32)');
  process.exit(2);
}

const downloader = new Downloader({
  destDir: path.resolve(destDir),
  isoName: name,
  version: `artifact-${sha256.slice(0, 12)}`,
  totalSize: size,
  sha256,
  chunksPerPart,
  maxRetries: 100,
  retryDelayMs: 1000,
  progressIntervalMs: 2000,
  saveIntervalMs: 5000,
  parts: [
    {
      name: 'part-00',
      size,
      sha256,
      url,
      base: 0,
    },
  ],
});

let lastLine = 0;

downloader.on('update', (event) => {
  if (event.type === 'progress') {
    const percent = Number(event.percent) || 0;
    if (percent - lastLine < 1 && percent < 100) return;
    lastLine = percent;
    const mb = (event.done / 1e6).toFixed(1);
    const total = (event.total / 1e6).toFixed(1);
    const speed = event.speed ? `${(event.speed / 1e6).toFixed(2)} MB/s` : '—';
    const eta = event.eta ? `${Math.ceil(event.eta)}s` : '—';
    console.log(`${percent.toFixed(1)}% ${mb}/${total} MB ${speed} ETA ${eta}`);
    return;
  }

  if (event.type === 'log') {
    console.log(`log: ${event.message}`);
    return;
  }

  if (event.type === 'state') {
    console.log(`estado: ${event.state}${event.message ? ` — ${event.message}` : ''}`);
  }
});

downloader.start().then((result) => {
  if (!result.ok) {
    console.error(result.error || 'não foi possível iniciar');
    process.exit(1);
  }
}).catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});

downloader.on('update', (event) => {
  if (event.type === 'state' && event.state === 'success') {
    process.exit(0);
  }
  if (event.type === 'state' && event.state === 'error') {
    process.exit(1);
  }
});
