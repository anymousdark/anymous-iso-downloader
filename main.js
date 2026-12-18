'use strict';

const { app, BrowserWindow, Menu, ipcMain, shell, clipboard } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const constants = require('./src/constants');
const { Downloader, TEMP_DIR_NAME } = require('./src/downloader');

const CHUNKS_PER_PART = constants.CHUNKS_PER_PART;

// Edição escolhida pelo utilizador na interface (uma só app, uma só versão).
let currentEdition = 'full';
let ISO_NAME = constants.EDITIONS[currentEdition].isoName;
let TOTAL_SIZE = constants.EDITIONS[currentEdition].totalSize;

function editionInfo(id = currentEdition) {
  const edition = constants.EDITIONS[id];
  return {
    id,
    label: edition.label,
    isoName: edition.isoName,
    totalSize: edition.totalSize,
    partsCount: edition.parts.length,
    sha256: edition.sha256,
    version: edition.version,
    parts: edition.parts.map((part) => ({ name: part.name, size: part.size })),
  };
}

function applyEdition(id) {
  if (!constants.EDITIONS[id]) return false;
  currentEdition = id;
  ISO_NAME = constants.EDITIONS[id].isoName;
  TOTAL_SIZE = constants.EDITIONS[id].totalSize;
  return true;
}

let mainWindow = null;
let downloader = null;

const screenshotArg = process.argv.find((arg) => arg.startsWith('--screenshot='));
const screenshotPath = screenshotArg ? screenshotArg.slice('--screenshot='.length) : null;

if (screenshotPath) {
  app.disableHardwareAcceleration();
}

function getDefaultDir() {
  const downloads = app.getPath('downloads');
  return path.join(downloads, `Anymous-${constants.EDITIONS[currentEdition].version}`);
}

function ensureDefaultDir() {
  try {
    fs.mkdirSync(getDefaultDir(), { recursive: true });
  } catch {}
  return getDefaultDir();
}

function existsDirectory(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function hasVentoyFolder(dir) {
  try {
    return (
      fs.existsSync(path.join(dir, 'ventoy')) ||
      fs.existsSync(path.join(dir, 'Ventoy'))
    );
  } catch {
    return false;
  }
}

function isRemovableDevice(device) {
  if (!device.startsWith('/dev/')) return false;
  const part = path.basename(device);
  const base = /^.*\dp\d+$/.test(part)
    ? part.replace(/p\d+$/, '')
    : part.replace(/\d+$/, '');

  for (const name of new Set([base, part])) {
    try {
      const value = fs
        .readFileSync(`/sys/class/block/${name}/removable`, 'utf8')
        .trim();
      if (value === '1') return true;
    } catch {}
  }
  return false;
}

function linuxMounts() {
  let raw = '';
  try {
    raw = fs.readFileSync('/proc/self/mounts', 'utf8');
  } catch {
    return [];
  }

  const mounts = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    const fields = line.split(' ');
    if (fields.length < 4) continue;

    const [device, encoded, fstype, options] = fields;
    const mountPoint = encoded
      .replace(/\\040/g, ' ')
      .replace(/\\011/g, '\t')
      .replace(/\\134/g, '\\');

    if (!/^(vfat|exfat|ntfs3?|fuseblk|msdos|udf)$/i.test(fstype)) continue;
    if (!options.split(',').includes('rw')) continue;
    if (!/^\/(media|run\/media|mnt)(\/|$)/.test(mountPoint)) continue;
    if (!existsDirectory(mountPoint)) continue;

    mounts.push({ device, mountPoint });
  }
  return mounts;
}

function findVentoyDrives() {
  const found = new Set();

  const add = (dir) => {
    const clean = dir.replace(/[\\/]+$/, '') || dir;
    if (existsDirectory(clean)) found.add(clean);
  };

  if (process.platform === 'win32') {
    for (let code = 67; code <= 90; code += 1) {
      const root = `${String.fromCharCode(code)}:\\`;
      if (!fs.existsSync(root)) continue;
      if (hasVentoyFolder(root)) add(root);
    }
    return [...found];
  }

  // 1. Pastas com a marca Ventoy (instalações normais).
  for (const base of ['/media', '/run/media', '/mnt']) {
    if (!existsDirectory(base)) continue;

    let entries = [];
    try {
      entries = fs.readdirSync(base, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const first = path.join(base, entry.name);
      if (hasVentoyFolder(first)) add(first);

      let children = [];
      try {
        children = fs.readdirSync(first, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const child of children) {
        if (!child.isDirectory()) continue;
        const second = path.join(first, child.name);
        if (hasVentoyFolder(second)) add(second);
      }
    }
  }

  // 2. Pens USB montadas (algumas instalações Ventoy não têm a pasta
  //    "ventoy", mas continuam a ser o destino natural da ISO).
  for (const { device, mountPoint } of linuxMounts()) {
    if (hasVentoyFolder(mountPoint) || isRemovableDevice(device)) {
      add(mountPoint);
    }
  }

  return [...found];
}

function chunkPlan() {
  const plan = [];
  for (const part of constants.PARTS) {
    for (let i = 0; i < CHUNKS_PER_PART; i += 1) {
      const start = Math.floor((part.size * i) / CHUNKS_PER_PART);
      const end = Math.floor((part.size * (i + 1)) / CHUNKS_PER_PART) - 1;
      plan.push({
        part,
        index: i,
        length: end - start + 1,
        file: `${part.name}.chunk-${String(i).padStart(2, '0')}`,
      });
    }
  }
  return plan;
}

function quickPlaces() {
  const places = [];
  const seen = new Set();
  const add = (label, dir, icon) => {
    if (!dir || seen.has(dir) || !existsDirectory(dir)) return;
    seen.add(dir);
    places.push({ label, path: dir, icon });
  };

  add('Início', os.homedir(), 'home');
  try { add('Transferências', app.getPath('downloads'), 'download'); } catch {}
  try { add('Documentos', app.getPath('documents'), 'doc'); } catch {}
  try { add('Ambiente de trabalho', app.getPath('desktop'), 'desktop'); } catch {}
  for (const dir of findVentoyDrives()) {
    add(`Ventoy · ${path.basename(dir)}`, dir, 'usb');
  }
  for (const { device, mountPoint } of linuxMounts()) {
    if (isRemovableDevice(device)) {
      add(`USB · ${path.basename(mountPoint)}`, mountPoint, 'usb');
    }
  }
  add('Sistema', '/', 'drive');
  return places;
}

function friendlyFsError(error) {
  const code = error?.code;
  if (code === 'EACCES' || code === 'EPERM') return 'Sem permissão para aceder a esta pasta.';
  if (code === 'ENOENT') return 'A pasta não existe.';
  if (code === 'ENOTDIR') return 'O caminho indicado não é uma pasta.';
  return error?.message || 'Erro ao aceder à pasta.';
}

function inspectDirectory(rawDir) {
  const dir = typeof rawDir === 'string' && rawDir ? rawDir : ensureDefaultDir();
  const tempDir = path.join(dir, TEMP_DIR_NAME);
  const finalPath = path.join(dir, ISO_NAME);
  const finalTmpPath = `${finalPath}.part`;

  let done = 0;
  let chunkFiles = 0;

  if (existsDirectory(tempDir)) {
    for (const item of chunkPlan()) {
      const file = path.join(tempDir, item.file);
      try {
        const st = fs.statSync(file);
        if (st.isFile()) {
          done += Math.min(st.size, item.length);
          chunkFiles += 1;
        }
      } catch {}
    }
  }
  done = Math.max(0, Math.min(done, TOTAL_SIZE));

  const busy = Boolean(downloader?.running && downloader.destDir === dir);
  let phase = busy ? downloader.phase : 'idle';
  let percent = TOTAL_SIZE ? (done / TOTAL_SIZE) * 100 : 0;
  if (busy) {
    if (downloader.phase === 'join') {
      percent = TOTAL_SIZE ? (downloader.joinDone / TOTAL_SIZE) * 100 : 0;
    } else if (downloader.phase === 'verify') {
      percent = TOTAL_SIZE ? (downloader.verifyDone / TOTAL_SIZE) * 100 : 0;
    } else {
      percent = TOTAL_SIZE ? (downloader.done / TOTAL_SIZE) * 100 : 0;
    }
  }

  return {
    dir,
    finalExists: fs.existsSync(finalPath),
    finalTmpExists: fs.existsSync(finalTmpPath),
    finalPath,
    stateExists: fs.existsSync(path.join(tempDir, 'state.json')),
    chunkFiles,
    partExists: chunkFiles > 0 || fs.existsSync(finalTmpPath),
    done,
    total: TOTAL_SIZE,
    percent,
    busy,
    phase,
    ventoyDrives: findVentoyDrives(),
  };
}

function sendToRenderer(event) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('download:event', event);
  }
}

function createDownloader(dir) {
  const edition = constants.EDITIONS[currentEdition];
  const instance = new Downloader({
    destDir: dir,
    isoName: edition.isoName,
    version: edition.version,
    totalSize: edition.totalSize,
    sha256: edition.sha256,
    parts: edition.parts.map((part) => ({ ...part })),
    chunksPerPart: CHUNKS_PER_PART,
  });
  instance.on('update', sendToRenderer);
  return instance;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1020,
    height: 720,
    minWidth: 900,
    minHeight: 640,
    show: false,
    backgroundColor: '#0a0c10',
    title: 'Anymous ISO Downloader',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  Menu.setApplicationMenu(null);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();

    if (screenshotPath) {
      setTimeout(async () => {
        try {
          const summary = await mainWindow.webContents.executeJavaScript(`({
            edition: document.querySelector('.edition-option.is-active')?.dataset.edition,
            sources: document.querySelectorAll('#sourceRows .source-row').length,
            isoName: document.getElementById('isoName').textContent,
            parts: document.getElementById('partsCount').textContent,
            footer: document.getElementById('footerEdition').textContent,
          })`);
          fs.writeFileSync(screenshotPath + '.json', JSON.stringify(summary));
          const image = await mainWindow.webContents.capturePage();
          fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
          fs.writeFileSync(screenshotPath, image.toPNG());
        } catch (error) {
          console.error('Screenshot failed:', error);
        } finally {
          app.quit();
        }
      }, 1800);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: constants.VERSION,
    appVersion: app.getVersion(),
    edition: currentEdition,
    editionLabel: constants.EDITIONS[currentEdition].label,
    editions: Object.keys(constants.EDITIONS).map((id) => editionInfo(id)),
    isoName: ISO_NAME,
    totalSize: TOTAL_SIZE,
    partsCount: constants.EDITIONS[currentEdition].parts.length,
    parts: editionInfo().parts,
    sha256: constants.EDITIONS[currentEdition].sha256,
    defaultDir: ensureDefaultDir(),
    platform: process.platform,
    ventoyDrives: findVentoyDrives(),
    places: quickPlaces(),
  }));

  ipcMain.handle('app:set-edition', (_event, id) => {
    if (typeof id !== 'string' || !applyEdition(id)) return null;
    return { ...editionInfo(), defaultDir: ensureDefaultDir() };
  });

  ipcMain.handle('fs:list-dir', async (_event, rawDir) => {
    const target =
      typeof rawDir === 'string' && rawDir ? path.resolve(rawDir) : os.homedir();
    try {
      const st = await fs.promises.stat(target);
      if (!st.isDirectory()) return { ok: false, error: 'O caminho não é uma pasta.' };

      const entries = await fs.promises.readdir(target, { withFileTypes: true });
      const dirs = [];
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        const full = path.join(target, entry.name);
        try {
          const info = await fs.promises.stat(full);
          if (info.isDirectory()) dirs.push({ name: entry.name, path: full });
        } catch {}
      }
      dirs.sort((a, b) =>
        a.name.localeCompare(b.name, 'pt', { sensitivity: 'base', numeric: true }),
      );

      let writable = false;
      try {
        await fs.promises.access(target, fs.constants.W_OK);
        writable = true;
      } catch {}

      const parentPath = path.dirname(target);
      return {
        ok: true,
        path: target,
        parent: parentPath === target ? null : parentPath,
        dirs,
        writable,
      };
    } catch (error) {
      return { ok: false, error: friendlyFsError(error) };
    }
  });

  ipcMain.handle('fs:make-dir', async (_event, rawParent, rawName) => {
    if (typeof rawParent !== 'string' || !path.isAbsolute(rawParent)) {
      return { ok: false, error: 'Pasta inválida.' };
    }
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name)) {
      return { ok: false, error: 'Nome de pasta inválido.' };
    }
    const parent = path.resolve(rawParent);
    const target = path.join(parent, name);
    if (path.dirname(target) !== parent) {
      return { ok: false, error: 'Nome de pasta inválido.' };
    }
    try {
      await fs.promises.mkdir(target);
      return { ok: true, path: target };
    } catch (error) {
      if (error?.code === 'EEXIST') {
        return { ok: false, error: 'Já existe uma pasta com esse nome.' };
      }
      return { ok: false, error: friendlyFsError(error) };
    }
  });

  ipcMain.handle('download:inspect', (_event, dir) => {
    try {
      return { ok: true, ...inspectDirectory(dir) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  ipcMain.handle('download:start', async (_event, dir) => {
    if (typeof dir !== 'string' || !path.isAbsolute(dir)) {
      return { ok: false, error: 'Pasta de destino inválida.' };
    }
    if (downloader?.running) {
      return { ok: false, error: 'Já existe uma transferência em curso.' };
    }

    downloader = createDownloader(dir);
    return downloader.start();
  });

  ipcMain.handle('download:pause', () => {
    if (!downloader) return { ok: false, error: 'Não há transferência em curso.' };
    return downloader.pause();
  });

  ipcMain.handle('download:cancel', () => {
    if (!downloader) return { ok: false, error: 'Não há transferência em curso.' };
    return downloader.cancel();
  });

  ipcMain.handle('download:clean', async (_event, dir) => {
    if (typeof dir !== 'string' || !path.isAbsolute(dir)) {
      return { ok: false, error: 'Pasta inválida.' };
    }
    if (downloader?.running && downloader.destDir === dir) {
      return { ok: false, error: 'A transferência está em curso.' };
    }
    try {
      await fs.promises.rm(path.join(dir, TEMP_DIR_NAME), {
        recursive: true,
        force: true,
      });
      await fs.promises.rm(`${path.join(dir, ISO_NAME)}.part`, { force: true });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  ipcMain.handle('download:remove-final', async (_event, dir) => {
    if (typeof dir !== 'string' || !path.isAbsolute(dir)) {
      return { ok: false, error: 'Pasta inválida.' };
    }
    if (downloader?.running && downloader.destDir === dir) {
      return { ok: false, error: 'A transferência está em curso.' };
    }
    const target = path.join(dir, ISO_NAME);
    if (path.basename(target) !== ISO_NAME) {
      return { ok: false, error: 'Ficheiro inválido.' };
    }
    try {
      await fs.promises.rm(target, { force: true });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  ipcMain.handle('shell:open-folder', async (_event, dir) => {
    if (typeof dir !== 'string' || !existsDirectory(dir)) {
      return { ok: false, error: 'Pasta inexistente.' };
    }
    const error = await shell.openPath(dir);
    return error ? { ok: false, error } : { ok: true };
  });

  ipcMain.handle('clipboard:write', (_event, text) => {
    if (typeof text === 'string') clipboard.writeText(text);
    return { ok: true };
  });
}

app.setName('Anymous ISO Downloader');
if (process.platform === 'win32') {
  app.setAppUserModelId('org.anymous.iso-downloader');
}

if (!app.requestSingleInstanceLock()) {
  // Evita duas janelas a escrever nos mesmos fragmentos.
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    ensureDefaultDir();
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    if (downloader) downloader.shutdown();
  });
}
