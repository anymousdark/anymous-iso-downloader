'use strict';

const bridge = window.api;
const $ = (id) => document.getElementById(id);

const ICONS = {
  home: '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10v8.5a1 1 0 0 0 1 1H10v-5.5h4v5.5h2.5a1 1 0 0 0 1-1V10"/></svg>',
  download: '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10"/><path d="m8 10.5 4 4 4-4"/><path d="M5 19.5h14"/></svg>',
  doc: '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1-1.5z"/><path d="M14 3.5V8h4"/></svg>',
  desktop: '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="12" rx="1.5"/><path d="M9 20h6"/><path d="M12 16.5V20"/></svg>',
  drive: '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7 9h10"/><circle cx="8" cy="14.5" r="1" fill="currentColor" stroke="none"/></svg>',
  usb: '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v13"/><path d="m8 11 4 4 4-4"/><rect x="8" y="16" width="8" height="4.5" rx="1"/></svg>',
  folder: '<svg class="icon icon-folder" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2.2H18.5a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>',
  chevron: '<svg class="icon chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
};

function makeIcon(name) {
  const holder = document.createElement('span');
  holder.innerHTML = ICONS[name] || ICONS.folder;
  return holder.firstElementChild;
}

const ui = {
  app: $('app'),
  appVersion: $('appVersion'),
  isoName: $('isoName'),
  sourceRows: $('sourceRows'),
  editionSwitch: $('editionSwitch'),
  heroEdition: $('heroEdition'),
  footerEdition: $('footerEdition'),
  totalSize: $('totalSize'),
  partsCount: $('partsCount'),
  sha: $('sha'),
  copySha: $('copySha'),
  destPath: $('destPath'),
  choose: $('choose'),
  ventoyBox: $('ventoyBox'),
  phase: $('phase'),
  percent: $('percent'),
  speed: $('speed'),
  eta: $('eta'),
  bytes: $('bytes'),
  bar: $('bar'),
  progressTrack: $('progressTrack'),
  message: $('message'),
  detail: $('detail'),
  start: $('start'),
  startLabel: $('startLabel'),
  pause: $('pause'),
  cancel: $('cancel'),
  open: $('open'),
  clean: $('clean'),
  removeFinal: $('removeFinal'),
  steps: [...document.querySelectorAll('.step')],
  stepLines: [...document.querySelectorAll('.step-line')],
  pickerBackdrop: $('pickerBackdrop'),
  pickerClose: $('pickerClose'),
  pickerUp: $('pickerUp'),
  pickerCrumbs: $('pickerCrumbs'),
  pickerList: $('pickerList'),
  pickerSide: $('pickerSide'),
  pickerStatus: $('pickerStatus'),
  pickerNewBtn: $('pickerNewBtn'),
  pickerCancel: $('pickerCancel'),
  pickerSelect: $('pickerSelect'),
  pickerNew: $('pickerNew'),
  pickerNewName: $('pickerNewName'),
  pickerNewCreate: $('pickerNewCreate'),
  pickerNewCancel: $('pickerNewCancel'),
};

let info = null;
let currentDir = '';
let eventUnsubscribe = null;
let transferBusy = false;
let copyTimer = null;

const picker = {
  open: false,
  path: '',
  parent: null,
  dirs: [],
  writable: false,
  places: [],
  hasListing: false,
};

const numberOne = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });
const numberZero = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 });

function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log10(bytes) / 3));
  const scaled = bytes / 1000 ** index;
  const formatted = index === 0 ? numberZero.format(scaled) : numberOne.format(scaled);
  return `${formatted} ${units[index]}`;
}

function formatPercent(value) {
  const percent = Math.max(0, Math.min(100, Number(value) || 0));
  return `${numberOne.format(percent)}%`;
}

function formatEta(seconds) {
  const total = Math.ceil(Number(seconds));
  if (!Number.isFinite(total) || total <= 0) return '—';
  if (total < 60) return `${total} s`;
  if (total < 3600) {
    const minutes = Math.floor(total / 60);
    const secs = total % 60;
    return `${minutes} min ${secs} s`;
  }
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return `${hours} h ${minutes} min`;
}

function basename(target) {
  const clean = String(target).replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || String(target);
}

function shortPath(target) {
  const text = String(target || '');
  const parts = text.split('/').filter(Boolean);
  if (parts.length <= 3) return text;
  return `…/${parts.slice(-2).join('/')}`;
}

function show(element, visible) {
  element.classList.toggle('hidden', !visible);
}

const STEP_STATES = {
  idle: { active: -1, done: 0 },
  download: { active: 0, done: 0 },
  join: { active: 1, done: 1 },
  verify: { active: 2, done: 2 },
  ready: { active: 1, done: 1 },
  paused: { active: 0, done: 0 },
  success: { active: -1, done: 3 },
  warn: { active: -1, done: 3 },
  error: { active: -1, done: 0 },
};

function setPhase(label, kind = 'idle') {
  ui.phase.textContent = label;
  ui.app.dataset.phase = kind;

  const state = STEP_STATES[kind] || STEP_STATES.idle;
  ui.steps.forEach((step, index) => {
    step.classList.toggle('done', index < state.done);
    step.classList.toggle('active', index === state.active);
  });
  ui.stepLines.forEach((line, index) => {
    line.classList.toggle('done', index < state.done);
  });
}

function setMessage(text, kind = '') {
  ui.message.textContent = text || '';
  if (kind) ui.message.dataset.kind = kind;
  else delete ui.message.dataset.kind;
}

function setDetail(text) {
  ui.detail.textContent = text || '';
  ui.detail.title = text || '';
}

function setControls(state) {
  const map = {
    idle: { start: true, pause: false, cancel: false, open: false, clean: false, removeFinal: false, choose: true },
    downloading: { start: false, pause: true, cancel: true, open: false, clean: false, removeFinal: false, choose: false },
    paused: { start: true, pause: false, cancel: false, open: false, clean: true, removeFinal: false, choose: true },
    joining: { start: false, pause: false, cancel: true, open: false, clean: false, removeFinal: false, choose: false },
    verifying: { start: false, pause: false, cancel: true, open: false, clean: false, removeFinal: false, choose: false },
    success: { start: false, pause: false, cancel: false, open: true, clean: false, removeFinal: false, choose: true },
    error: { start: true, pause: false, cancel: false, open: false, clean: true, removeFinal: false, choose: true },
    exists: { start: false, pause: false, cancel: false, open: true, clean: true, removeFinal: true, choose: true },
  };
  const current = map[state] || map.idle;
  show(ui.start, current.start);
  show(ui.pause, current.pause);
  show(ui.cancel, current.cancel);
  show(ui.open, current.open);
  show(ui.clean, current.clean);
  show(ui.removeFinal, current.removeFinal);
  ui.choose.disabled = !current.choose;
  ui.start.disabled = false;
}

function renderDest() {
  ui.destPath.textContent = shortPath(currentDir);
  ui.destPath.title = currentDir;
}

function updateProgress(event) {
  const phase = event.phase || 'idle';
  const done = Number(event.done) || 0;
  const total = Number(event.total) || 0;
  const percent = Math.max(0, Math.min(100, Number(event.percent) || 0));

  ui.bar.style.width = `${percent}%`;
  ui.percent.textContent = formatPercent(percent);
  ui.bytes.textContent = `${formatBytes(done)} / ${formatBytes(total)}`;
  ui.progressTrack.setAttribute('aria-valuenow', String(Math.round(percent)));

  if (phase === 'download') {
    ui.speed.textContent = event.speed ? `${formatBytes(event.speed)}/s` : '—';
    ui.eta.textContent = event.eta ? `Faltam ${formatEta(event.eta)}` : '—';
  } else if (phase === 'join') {
    ui.speed.textContent = 'A juntar';
    ui.eta.textContent = '—';
  } else if (phase === 'verify') {
    ui.speed.textContent = 'SHA-256';
    ui.eta.textContent = '—';
  } else if (phase === 'success') {
    ui.speed.textContent = 'Verificado';
    ui.eta.textContent = '—';
  } else {
    ui.speed.textContent = '—';
    ui.eta.textContent = '—';
  }
}

function renderVentoy(drives) {
  ui.ventoyBox.textContent = '';
  const unique = [...new Set((drives || []).filter(Boolean))];

  if (!unique.length) {
    ui.ventoyBox.classList.add('hidden');
    return;
  }

  ui.ventoyBox.classList.remove('hidden');

  const label = document.createElement('span');
  label.className = 'ventoy-label';
  label.textContent = 'Pen USB';
  ui.ventoyBox.append(label);

  for (const drive of unique) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ventoy-chip';
    button.title = drive;
    button.disabled = transferBusy;
    button.append(makeIcon('usb'));

    const name = document.createElement('span');
    name.textContent = basename(drive);
    button.append(name);

    if (drive === currentDir) button.classList.add('active');

    button.addEventListener('click', async () => {
      if (currentDir === drive) return;
      if (transferBusy) {
        setMessage('Há uma transferência em curso. Pausa-a antes de mudar de pasta.', 'warn');
        return;
      }
      currentDir = drive;
      renderDest();
      await refresh();
    });
    ui.ventoyBox.append(button);
  }
}

async function refresh() {
  if (!currentDir) return;

  const result = await bridge.inspect(currentDir);
  if (!result.ok) {
    setMessage(result.error || 'Não foi possível inspecionar a pasta.', 'error');
    return;
  }

  transferBusy = Boolean(result.busy);
  renderDest();
  renderVentoy(result.ventoyDrives);

  if (result.busy) {
    const kind = result.phase === 'join' ? 'join' : result.phase === 'verify' ? 'verify' : 'download';
    setPhase(
      result.phase === 'join'
        ? 'A juntar as partes'
        : result.phase === 'verify'
          ? 'A verificar SHA-256'
          : 'A transferir',
      kind,
    );
    updateProgress({
      phase: result.phase,
      done: result.done,
      total: result.total,
      percent: result.percent,
      speed: null,
      eta: null,
    });
    setControls(kind === 'join' ? 'joining' : kind === 'verify' ? 'verifying' : 'downloading');
    setMessage('Transferência em curso…', 'info');
    return;
  }

  if (result.finalExists) {
    setPhase('Concluído', 'success');
    updateProgress({
      phase: 'success',
      done: result.total,
      total: result.total,
      percent: 100,
    });
    setControls('exists');
    setMessage(
      `Já existe uma ISO nesta pasta:\n${result.finalPath}\nRemove-a ou escolhe outra pasta para transferir de novo.`,
      'warn',
    );
    setDetail('');
    return;
  }

  if (result.done >= result.total && result.done > 0) {
    setPhase('Pronto para juntar', 'ready');
    updateProgress({
      phase: 'join',
      done: result.done,
      total: result.total,
      percent: 100,
    });
    setControls('paused');
    ui.startLabel.textContent = 'Juntar e verificar';
    setMessage('Os fragmentos estão completos. Falta juntar e verificar o SHA-256.', 'info');
    setDetail('');
    return;
  }

  if (result.done > 0) {
    setPhase('Em pausa', 'paused');
    updateProgress({
      phase: 'download',
      done: result.done,
      total: result.total,
      percent: result.percent,
      speed: null,
      eta: null,
    });
    setControls('paused');
    ui.startLabel.textContent = 'Retomar';
    setMessage('Foi encontrada uma transferência anterior. Podes retomá-la.', 'info');
    setDetail('');
    return;
  }

  setPhase('Pronto', 'idle');
  updateProgress({
    phase: 'idle',
    done: 0,
    total: result.total,
    percent: 0,
  });
  setControls('idle');
  ui.startLabel.textContent = 'Descarregar';
  setMessage('', '');
  setDetail('');
}

function onState(event) {
  switch (event.state) {
    case 'downloading':
      transferBusy = true;
      setPhase('A transferir', 'download');
      setControls('downloading');
      setMessage('A transferir as duas partes do GitHub…', 'info');
      setDetail('');
      break;
    case 'joining':
      transferBusy = true;
      setPhase('A juntar as partes', 'join');
      setControls('joining');
      setMessage('A juntar os fragmentos numa única ISO…', 'info');
      setDetail('');
      break;
    case 'verifying':
      transferBusy = true;
      setPhase('A verificar SHA-256', 'verify');
      setControls('verifying');
      setMessage('A ler a ISO e a calcular o SHA-256…', 'info');
      setDetail('');
      break;
    case 'paused':
      transferBusy = false;
      setPhase('Em pausa', 'paused');
      setControls('paused');
      ui.startLabel.textContent = 'Retomar';
      setMessage(event.message || 'Transferência em pausa.', 'warn');
      break;
    case 'cancelled':
      transferBusy = false;
      setPhase('Cancelado', 'paused');
      setControls('paused');
      ui.startLabel.textContent = 'Retomar';
      setMessage(event.message || 'Transferência cancelada.', 'warn');
      break;
    case 'success':
      transferBusy = false;
      setPhase('Concluído', 'success');
      setControls('success');
      updateProgress({
        phase: 'success',
        done: info?.totalSize,
        total: info?.totalSize,
        percent: 100,
      });
      setMessage(`${event.message || 'ISO transferida e verificada.'}\n${event.path || ''}`, 'success');
      setDetail('');
      break;
    case 'error':
      transferBusy = false;
      setPhase('Erro', 'error');
      setControls('error');
      ui.startLabel.textContent = 'Tentar novamente';
      setMessage(event.message || 'Ocorreu um erro.', 'error');
      break;
    case 'exists':
      transferBusy = false;
      setPhase('Já existe', 'warn');
      setControls('exists');
      setMessage(`${event.message || 'Já existe uma ISO.'}\n${event.path || ''}`, 'warn');
      break;
    case 'idle':
      transferBusy = false;
      refresh();
      break;
    default:
      break;
  }
}

function onEvent(event) {
  if (!event || typeof event !== 'object') return;

  if (event.type === 'progress') {
    updateProgress(event);
    if (event.phase === 'download') setPhase('A transferir', 'download');
    else if (event.phase === 'join') setPhase('A juntar as partes', 'join');
    else if (event.phase === 'verify') setPhase('A verificar SHA-256', 'verify');
    else if (event.phase === 'success') setPhase('Concluído', 'success');
    return;
  }

  if (event.type === 'state') {
    onState(event);
    return;
  }

  if (event.type === 'log') {
    setDetail(event.message || '');
  }
}

async function start() {
  if (!currentDir) return;
  transferBusy = true;
  setMessage('A preparar a transferência…', 'info');
  setDetail('');
  setControls('downloading');

  const result = await bridge.start(currentDir);
  if (!result.ok) {
    setMessage(result.error || 'Não foi possível iniciar a transferência.', 'error');
    await refresh();
  }
}

async function pause() {
  const result = await bridge.pause();
  if (!result.ok) {
    setMessage(result.error, 'error');
    return;
  }
  setMessage('A pausar…', 'info');
}

async function cancel() {
  const result = await bridge.cancel();
  if (!result.ok) {
    setMessage(result.error, 'error');
    return;
  }
  setMessage('A cancelar…', 'info');
}

async function clean() {
  const confirmed = window.confirm(
    'Apagar os fragmentos temporários desta pasta?\n\nA ISO final (se existir) não é apagada.',
  );
  if (!confirmed) return;
  const result = await bridge.clean(currentDir);
  if (!result.ok) {
    setMessage(result.error || 'Não foi possível limpar.', 'error');
    return;
  }
  await refresh();
  setMessage('Fragmentos temporários removidos.', 'info');
}

async function removeFinal() {
  const confirmed = window.confirm(
    'Apagar a ISO existente nesta pasta?\n\nEsta ação não pode ser desfeita.',
  );
  if (!confirmed) return;
  const result = await bridge.removeFinal(currentDir);
  if (!result.ok) {
    setMessage(result.error || 'Não foi possível remover a ISO.', 'error');
    return;
  }
  await refresh();
}

async function openFolder() {
  const result = await bridge.openFolder(currentDir);
  if (!result.ok) setMessage(result.error || 'Não foi possível abrir a pasta.', 'error');
}

async function copySha() {
  if (!info) return;
  await bridge.copy(info.sha256);
  ui.copySha.classList.add('copied');
  setDetail('SHA-256 copiado para a área de transferência.');
  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    ui.copySha.classList.remove('copied');
  }, 1600);
}

/* ---------- Seletor de pastas integrado ---------- */

function setPickerStatus(text, kind = '') {
  ui.pickerStatus.textContent = text || '';
  ui.pickerStatus.className = `picker-status${kind ? ` ${kind}` : ''}`;
}

function renderPickerPlaces() {
  ui.pickerSide.textContent = '';
  for (const place of picker.places) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'picker-place';
    button.dataset.path = place.path;
    button.title = place.path;
    button.append(makeIcon(place.icon || 'folder'));
    const label = document.createElement('span');
    label.textContent = place.label;
    button.append(label);
    button.addEventListener('click', () => loadPicker(place.path));
    ui.pickerSide.append(button);
  }
}

function updatePickerPlaces() {
  for (const button of ui.pickerSide.querySelectorAll('.picker-place')) {
    button.classList.toggle('active', button.dataset.path === picker.path);
  }
}

function renderPickerCrumbs() {
  ui.pickerCrumbs.textContent = '';
  const segments = picker.path.split('/').filter(Boolean);

  const root = document.createElement('button');
  root.type = 'button';
  root.className = 'crumb';
  root.textContent = 'Sistema';
  if (segments.length === 0) root.classList.add('current');
  else root.addEventListener('click', () => loadPicker('/'));
  ui.pickerCrumbs.append(root);

  let accumulated = '';
  segments.forEach((segment, index) => {
    const sep = document.createElement('span');
    sep.className = 'crumb-sep';
    sep.textContent = '/';
    ui.pickerCrumbs.append(sep);

    accumulated += `/${segment}`;
    const isLast = index === segments.length - 1;
    const crumb = document.createElement('button');
    crumb.type = 'button';
    crumb.className = 'crumb';
    crumb.textContent = segment;
    if (isLast) crumb.classList.add('current');
    else {
      const target = accumulated;
      crumb.addEventListener('click', () => loadPicker(target));
    }
    ui.pickerCrumbs.append(crumb);
  });

  requestAnimationFrame(() => {
    ui.pickerCrumbs.scrollLeft = ui.pickerCrumbs.scrollWidth;
  });
}

function renderPicker() {
  ui.pickerUp.disabled = !picker.parent;
  renderPickerCrumbs();
  updatePickerPlaces();

  ui.pickerList.textContent = '';
  if (!picker.dirs.length) {
    const empty = document.createElement('div');
    empty.className = 'picker-empty';
    empty.textContent = 'Esta pasta não tem subpastas.';
    ui.pickerList.append(empty);
  } else {
    for (const dir of picker.dirs) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'dir-row';
      row.append(makeIcon('folder'));
      const name = document.createElement('span');
      name.className = 'dir-name';
      name.textContent = dir.name;
      row.append(name);
      row.append(makeIcon('chevron'));
      row.addEventListener('click', () => loadPicker(dir.path));
      ui.pickerList.append(row);
    }
  }

  ui.pickerSelect.disabled = !picker.writable;
  ui.pickerSelect.title = picker.writable ? '' : 'Sem permissão de escrita nesta pasta.';
  const count = picker.dirs.length === 1 ? '1 subpasta' : `${picker.dirs.length} subpastas`;
  setPickerStatus(`${count} · ${picker.writable ? 'pode escrever' : 'sem permissão de escrita'}`);
}

async function loadPicker(target) {
  setPickerStatus('A abrir…');
  const result = await bridge.listDir(target);
  if (!result.ok) {
    setPickerStatus(result.error || 'Não foi possível abrir a pasta.', 'error');
    return false;
  }
  picker.path = result.path;
  picker.parent = result.parent;
  picker.dirs = result.dirs || [];
  picker.writable = Boolean(result.writable);
  picker.hasListing = true;
  renderPicker();
  return true;
}

function openPicker() {
  if (transferBusy) return;
  picker.open = true;
  picker.hasListing = false;
  picker.path = '';
  picker.parent = null;
  picker.dirs = [];
  hideNewFolder();
  ui.pickerBackdrop.classList.remove('hidden');
  renderPickerPlaces();
  loadPicker(currentDir || (info?.places?.[0]?.path ?? '/'));
}

function closePicker() {
  picker.open = false;
  ui.pickerBackdrop.classList.add('hidden');
  hideNewFolder();
}

function hideNewFolder() {
  ui.pickerNew.classList.add('hidden');
  ui.pickerNewName.value = '';
}

function showNewFolder() {
  if (!picker.hasListing) return;
  if (!picker.writable) {
    setPickerStatus('Não é possível criar pastas nesta pasta.', 'warn');
    return;
  }
  ui.pickerNew.classList.remove('hidden');
  ui.pickerNewName.focus();
}

async function createFolder() {
  const name = ui.pickerNewName.value.trim();
  if (!name) {
    setPickerStatus('Escreve um nome para a nova pasta.', 'warn');
    ui.pickerNewName.focus();
    return;
  }
  const result = await bridge.makeDir(picker.path, name);
  if (!result.ok) {
    setPickerStatus(result.error || 'Não foi possível criar a pasta.', 'error');
    return;
  }
  hideNewFolder();
  const opened = await loadPicker(result.path);
  if (opened) setPickerStatus(`Pasta "${name}" criada.`, 'ok');
}

async function selectPickerFolder() {
  if (!picker.hasListing || !picker.path || !picker.writable) return;
  const selected = picker.path;
  closePicker();
  if (selected === currentDir) return;
  currentDir = selected;
  renderDest();
  await refresh();
}

/* ---------- Edição (completa / mini) ---------- */

function renderEdition() {
  if (!info) return;

  ui.isoName.textContent = info.isoName;
  ui.isoName.title = info.isoName;
  ui.totalSize.textContent = formatBytes(info.totalSize);
  ui.partsCount.textContent = String(info.partsCount || 1);
  ui.sha.textContent = info.sha256;

  const label = info.editionLabel || info.isoName;
  const parts = info.partsCount || 1;
  if (ui.heroEdition) {
    ui.heroEdition.textContent = `${label} · amd64 · ${formatBytes(info.totalSize)}`;
  }
  if (ui.footerEdition) {
    ui.footerEdition.textContent = `${label} · ${parts} parte${parts === 1 ? '' : 's'} · ${formatBytes(info.totalSize)}`;
  }

  if (ui.editionSwitch) {
    ui.editionSwitch.textContent = '';
    for (const edition of info.editions || []) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'edition-option' + (edition.id === info.edition ? ' is-active' : '');
      button.dataset.edition = edition.id;
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', edition.id === info.edition ? 'true' : 'false');
      button.title = edition.label;
      button.textContent = edition.id === 'mini' ? 'Mini' : 'Completa';
      ui.editionSwitch.appendChild(button);
    }
  }

  if (ui.sourceRows) {
    ui.sourceRows.textContent = '';
    for (const [index, part] of (info.parts || []).entries()) {
      const row = document.createElement('div');
      row.className = 'source-row';

      const number = document.createElement('span');
      number.className = 'source-index mono';
      number.textContent = String(index + 1).padStart(2, '0');

      const name = document.createElement('span');
      name.className = 'source-name mono';
      name.textContent = part.name === 'iso' ? info.isoName : `${info.isoName}.${part.name}`;

      const size = document.createElement('span');
      size.className = 'source-size mono';
      size.textContent = formatBytes(part.size);

      row.append(number, name, size);
      ui.sourceRows.appendChild(row);
    }
  }
}

/* ---------- Inicialização ---------- */

async function init() {
  try {
    info = await bridge.getInfo();
    currentDir = info.defaultDir;
    picker.places = info.places || [];

    if (info.appVersion) ui.appVersion.textContent = info.appVersion;
    renderEdition();

    renderDest();
    await refresh();
    eventUnsubscribe = bridge.onEvent(onEvent);
  } catch (error) {
    setMessage(`Não foi possível iniciar a interface: ${error.message}`, 'error');
  }
}

ui.start.addEventListener('click', start);
ui.pause.addEventListener('click', pause);
ui.cancel.addEventListener('click', cancel);
ui.choose.addEventListener('click', openPicker);
ui.clean.addEventListener('click', clean);
ui.removeFinal.addEventListener('click', removeFinal);
ui.open.addEventListener('click', openFolder);
ui.copySha.addEventListener('click', copySha);
ui.editionSwitch.addEventListener('click', async (event) => {
  const button = event.target.closest('.edition-option');
  if (!button || button.classList.contains('is-active')) return;
  const previousDefault = info.defaultDir;
  const updated = await bridge.setEdition(button.dataset.edition);
  if (!updated) return;
  info = { ...info, ...updated, edition: updated.edition || updated.id, editionLabel: updated.editionLabel || updated.label };
  if (currentDir === previousDefault && updated.defaultDir) {
    currentDir = updated.defaultDir;
    renderDest();
  }
  renderEdition();
  await refresh();
});

ui.pickerClose.addEventListener('click', closePicker);
ui.pickerCancel.addEventListener('click', closePicker);
ui.pickerUp.addEventListener('click', () => {
  if (picker.parent) loadPicker(picker.parent);
});
ui.pickerSelect.addEventListener('click', selectPickerFolder);
ui.pickerNewBtn.addEventListener('click', showNewFolder);
ui.pickerNewCancel.addEventListener('click', hideNewFolder);
ui.pickerNewCreate.addEventListener('click', createFolder);
ui.pickerNewName.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    createFolder();
  }
});
ui.pickerBackdrop.addEventListener('mousedown', (event) => {
  if (event.target === ui.pickerBackdrop) closePicker();
});

window.addEventListener('keydown', (event) => {
  if (!picker.open) return;
  if (event.key === 'Escape') {
    if (!ui.pickerNew.classList.contains('hidden')) hideNewFolder();
    else closePicker();
  }
});

window.addEventListener('unhandledrejection', (event) => {
  const message = event.reason?.message || String(event.reason);
  setMessage(`Erro inesperado: ${message}`, 'error');
});

window.addEventListener('beforeunload', () => {
  if (eventUnsubscribe) eventUnsubscribe();
});

init();
