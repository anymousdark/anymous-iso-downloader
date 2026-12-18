'use strict';

// Edições publicadas. A edição escolhida vem da variável de ambiente
// ANYMOUS_ISO_EDITION (o atalho "Anymous ISO Downloader (mini)" define-a);
// sem ela usa-se a ISO completa.
const EDITIONS = {
  full: {
    label: 'Anymous 18.1-r4',
    version: '18.1-r4',
    isoName: 'Anymous-18.1-r4-amd64.iso',
    totalSize: 3897638912,
    sha256: 'fd0a42a0b2c1cdea9e7dec876626bbab8259517b77e8cbdab05f5563d005b3b7',
    parts: [
      {
        name: 'part-00',
        size: 1992294400,
        sha256: '712273074e4939024c467764685ee4c67a4775c97ec4e82351a08fcc2af7b0ad',
        base: 0,
      },
      {
        name: 'part-01',
        size: 1905344512,
        sha256: '8ae30baffe031e6fd769def71df736b0e5fb3fb107255371a3494a6e5dd8adab',
        base: 1992294400,
      },
    ],
  },
  mini: {
    label: 'Anymous 18.5-mini',
    version: '18.5-mini',
    isoName: 'Anymous-18.5-mini-amd64.iso',
    totalSize: 2475753472,
    sha256: 'eb6ae5da0ff492efcf860b079066be891d569b67d56679954ae20d8101bf7333',
    parts: [
      {
        name: 'iso',
        size: 2475753472,
        sha256: 'eb6ae5da0ff492efcf860b079066be891d569b67d56679954ae20d8101bf7333',
        base: 0,
      },
    ],
  },
};

const EDITION = process.env.ANYMOUS_ISO_EDITION === 'mini' ? 'mini' : 'full';
const SELECTED = EDITIONS[EDITION];

const VERSION = SELECTED.version;
const ISO_NAME = SELECTED.isoName;
const TOTAL_SIZE = SELECTED.totalSize;
const SHA256 = SELECTED.sha256;
const BASE_URL = `https://github.com/anymousdark/anymous-os/releases/download/v${VERSION}`;

// 32 fragmentos por parte (64 ligações): mais paralelismo em redes lentas
// ou com muita perda de pacotes, onde cada ligação recebe poucos KB/s.
const CHUNKS_PER_PART = 32;

const PARTS = SELECTED.parts.map((part) => ({
  ...part,
  url: part.name === 'iso' ? `${BASE_URL}/${ISO_NAME}` : `${BASE_URL}/${ISO_NAME}.${part.name}`,
}));

// Validação defensiva: se os números mudarem, a app não junta partes erradas.
const SUM = PARTS.reduce((total, part) => total + part.size, 0);
if (SUM !== TOTAL_SIZE) {
  throw new Error(`Constantes inválidas: soma das partes ${SUM} != ${TOTAL_SIZE}`);
}

module.exports = {
  EDITION,
  EDITIONS,
  VERSION,
  ISO_NAME,
  TOTAL_SIZE,
  SHA256,
  BASE_URL,
  CHUNKS_PER_PART,
  PARTS,
};
