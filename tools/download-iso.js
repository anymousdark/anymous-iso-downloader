#!/usr/bin/env node
'use strict';
const constants = require('../src/constants');
const { Downloader } = require('../src/downloader');

const downloader = new Downloader({
  destDir: '/home/aycher/anymous-iso-r4',
  isoName: constants.ISO_NAME,
  version: constants.VERSION,
  totalSize: constants.TOTAL_SIZE,
  sha256: constants.SHA256,
  parts: constants.PARTS.map((part) => ({ ...part })),
  chunksPerPart: constants.CHUNKS_PER_PART,
  maxRetries: 100,
  retryDelayMs: 2000,
  progressIntervalMs: 1000,
  saveIntervalMs: 5000,
});

downloader.on('update', (ev) => {
  if (ev.type === 'log') {
    process.stdout.write(`[log] ${ev.message}\n`);
    return;
  }
  if (ev.state) {
    let extra = '';
    if (ev.done !== undefined && ev.totalSize !== undefined) {
      const pct = ((ev.done / ev.totalSize) * 100).toFixed(1);
      extra = ` ${pct}% (${(ev.done / 1e9).toFixed(2)}/${(ev.totalSize / 1e9).toFixed(2)} GB)`;
    }
    process.stdout.write(`[state:${ev.state}]${extra} ${ev.message || ''}\n`);
  }
});

process.on('SIGTERM', () => {
  downloader.shutdown();
  process.exit(0);
});
process.on('SIGINT', () => {
  downloader.shutdown();
  process.exit(0);
});

downloader.start().then((result) => {
  if (result && result.ok === false) {
    process.stderr.write(`ERRO: ${result.error}\n`);
    process.exit(1);
  }
});
