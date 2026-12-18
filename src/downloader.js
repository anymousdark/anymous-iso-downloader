'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter, once } = require('node:events');

const TEMP_DIR_NAME = '.anymous-iso-downloader';
const USER_AGENT = 'Anymous-ISO-Downloader/1.0.2';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

class Downloader extends EventEmitter {
  constructor(options) {
    super();

    this.destDir = options.destDir;
    this.isoName = options.isoName;
    this.version = options.version;
    this.totalSize = options.totalSize;
    this.sha256 = options.sha256;
    this.parts = options.parts;
    this.chunksPerPart = options.chunksPerPart || 8;
    this.maxRetries = options.maxRetries ?? 24;
    this.retryDelayMs = options.retryDelayMs ?? 1500;
    this.maxBackoffMs = options.maxBackoffMs ?? 8000;
    this.stallTimeoutMs = options.stallTimeoutMs ?? 15000;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 20000;
    this.progressIntervalMs = options.progressIntervalMs ?? 1000;
    this.saveIntervalMs = options.saveIntervalMs ?? 5000;

    this.tempDir = path.join(this.destDir, TEMP_DIR_NAME);
    this.statePath = path.join(this.tempDir, 'state.json');
    this.finalPath = path.join(this.destDir, this.isoName);
    this.finalTmpPath = this.finalPath + '.part';

    this.chunks = [];
    this.done = 0;
    this.joinDone = 0;
    this.verifyDone = 0;
    this.verifyTotal = 0;

    this.running = false;
    this.paused = false;
    this.cancelled = false;
    this.failed = false;
    this.phase = 'idle';

    this._controllers = new Set();
    this._handles = new Set();
    this._timer = null;
    this._lastProgressAt = Date.now();
    this._lastProgressDone = 0;
    this._speed = 0;
    this._lastSaveAt = 0;
    this._errorMessage = '';
    this._startPromise = null;
  }

  _emit(type, data = {}) {
    this.emit('update', { type, ...data });
  }

  _log(message) {
    this._emit('log', { message });
  }

  _buildChunks() {
    const chunks = [];
    for (let p = 0; p < this.parts.length; p += 1) {
      const part = this.parts[p];
      for (let i = 0; i < this.chunksPerPart; i += 1) {
        const start = Math.floor((part.size * i) / this.chunksPerPart);
        const end = Math.floor((part.size * (i + 1)) / this.chunksPerPart) - 1;
        chunks.push({
          key: `p${p}-${String(i).padStart(2, '0')}`,
          partIndex: p,
          index: i,
          start,
          end,
          length: end - start + 1,
          done: 0,
          file: path.join(
            this.tempDir,
            `${part.name}.chunk-${String(i).padStart(2, '0')}`,
          ),
        });
      }
    }
    return chunks;
  }

  _statePayload() {
    return {
      version: this.version,
      isoName: this.isoName,
      totalSize: this.totalSize,
      sha256: this.sha256,
      chunksPerPart: this.chunksPerPart,
      updatedAt: new Date().toISOString(),
      chunks: this.chunks.map((chunk) => ({
        key: chunk.key,
        done: chunk.done,
      })),
    };
  }

  _loadState() {
    try {
      const raw = fs.readFileSync(this.statePath, 'utf8');
      const data = JSON.parse(raw);
      if (
        data.version !== this.version ||
        data.isoName !== this.isoName ||
        data.totalSize !== this.totalSize ||
        data.sha256 !== this.sha256 ||
        data.chunksPerPart !== this.chunksPerPart ||
        !Array.isArray(data.chunks)
      ) {
        return null;
      }
      const map = new Map();
      for (const item of data.chunks) {
        if (item && typeof item.key === 'string') {
          const done = Number(item.done);
          if (Number.isFinite(done)) {
            map.set(item.key, Math.max(0, Math.floor(done)));
          }
        }
      }
      return map;
    } catch {
      return null;
    }
  }

  _saveState(force = false) {
    const now = Date.now();
    if (!force && now - this._lastSaveAt < this.saveIntervalMs) return;
    this._lastSaveAt = now;

    try {
      fs.mkdirSync(this.tempDir, { recursive: true });
      const payload = JSON.stringify(this._statePayload(), null, 2);
      const tmp = `${this.statePath}.tmp`;
      fs.writeFileSync(tmp, payload, { mode: 0o600 });
      try {
        fs.renameSync(tmp, this.statePath);
      } catch {
        fs.rmSync(this.statePath, { force: true });
        fs.renameSync(tmp, this.statePath);
      }
    } catch (error) {
      this._log(`Aviso: não foi possível guardar o estado (${error.message}).`);
    }
  }

  _computeDone() {
    let done = 0;
    for (const chunk of this.chunks) done += chunk.done;
    this.done = done;
  }

  _fail(message) {
    if (!this.failed) {
      this.failed = true;
      this._errorMessage = message;
    }
    this._abortAll();
  }

  async _prepare() {
    await fsp.mkdir(this.destDir, { recursive: true });

    if (fs.existsSync(this.finalPath)) {
      let size = 0;
      try {
        size = (await fsp.stat(this.finalPath)).size;
      } catch {}
      this._emit('state', {
        state: 'exists',
        message: `Já existe uma ISO nesta pasta (${size} bytes).`,
        path: this.finalPath,
      });
      return false;
    }

    await fsp.mkdir(this.tempDir, { recursive: true });

    // Um join interrompido deixa um .part; pode ser recriado a partir dos fragmentos.
    try {
      await fsp.rm(this.finalTmpPath, { force: true });
    } catch {}

    this.chunks = this._buildChunks();
    this.done = 0;

    const stateExists = fs.existsSync(this.statePath);
    const state = this._loadState();
    if (stateExists && !state) {
      this._log('Estado anterior inválido; a recomeçar os fragmentos.');
      await fsp.rm(this.tempDir, { recursive: true, force: true });
      await fsp.mkdir(this.tempDir, { recursive: true });
    }

    // O tamanho real de cada fragmento é a fonte de verdade para retomar.
    for (const chunk of this.chunks) {
      let size = 0;
      try {
        const st = await fsp.stat(chunk.file);
        if (st.isFile()) size = st.size;
      } catch {}
      if (size > chunk.length) {
        await fsp.rm(chunk.file, { force: true });
        size = 0;
      }
      chunk.done = clamp(size, 0, chunk.length);
    }
    this._computeDone();

    const sum = this.parts.reduce((total, part) => total + part.size, 0);
    if (sum !== this.totalSize) {
      throw new Error(
        'Configuração inválida: a soma das partes não coincide com o tamanho total.',
      );
    }

    // Espaço para os fragmentos + ISO final. Em exFAT (Ventoy) isto é mesmo necessário.
    try {
      const st = await fsp.statfs(this.destDir);
      const available = Number(st.bavail) * Number(st.bsize);
      const needed =
        this.totalSize +
        Math.max(0, this.totalSize - this.done) +
        128 * 1024 * 1024;
      if (Number.isFinite(available) && available < needed) {
        this._emit('state', {
          state: 'error',
          message:
            `Espaço insuficiente em ${this.destDir}. ` +
            `São precisos ~${(needed / 1e9).toFixed(2)} GB livres ` +
            '(fragmentos temporários + ISO final). ' +
            'Podes escolher o disco do sistema e copiar a ISO para o Ventoy no fim.',
        });
        return false;
      }
    } catch {}

    this._saveState(true);
    return true;
  }

  async start() {
    if (this.running) {
      return { ok: false, error: 'Já existe uma transferência em curso.' };
    }

    this.running = true;
    this.paused = false;
    this.cancelled = false;
    this.failed = false;
    this.phase = 'preparing';
    this._errorMessage = '';
    this._speed = 0;

    this._startPromise = (async () => {
      try {
        const ready = await this._prepare();
        if (!ready) {
          this.running = false;
          this.phase = 'idle';
          return;
        }

        if (this.done >= this.totalSize) {
          await this._joinAndVerify();
          return;
        }

        this.phase = 'download';
        this._emit('state', { state: 'downloading' });
        this._startTimer();
        await this._runWorkers();

        if (this.cancelled) {
          this.phase = 'cancelled';
          this._emit('state', {
            state: 'cancelled',
            message: 'Transferência cancelada. Podes retomar mais tarde.',
          });
        } else if (this.paused) {
          this.phase = 'paused';
          this._emit('state', {
            state: 'paused',
            message: 'Transferência em pausa.',
          });
        } else if (this.failed) {
          this.phase = 'error';
          this._emit('state', {
            state: 'error',
            message: this._errorMessage || 'A transferência falhou.',
          });
        } else if (this.done >= this.totalSize) {
          await this._joinAndVerify();
        } else {
          this._fail('A transferência terminou incompleta.');
          this.phase = 'error';
          this._emit('state', {
            state: 'error',
            message: this._errorMessage,
          });
        }
      } catch (error) {
        if (this.cancelled) {
          this.phase = 'cancelled';
          this._emit('state', {
            state: 'cancelled',
            message: 'Transferência cancelada. Podes retomar mais tarde.',
          });
        } else {
          this.failed = true;
          this.phase = 'error';
          this._errorMessage = error.message || String(error);
          this._emit('state', {
            state: 'error',
            message: this._errorMessage,
          });
        }
      } finally {
        this._stopTimer();
        this._saveState(true);
        this.running = false;
        this._startPromise = null;
      }
    })();

    return { ok: true };
  }

  _startTimer() {
    this._stopTimer();
    this._lastProgressAt = Date.now();
    this._lastProgressDone = this.done;

    this._timer = setInterval(() => {
      if (!this.running) return;

      const now = Date.now();
      const dt = Math.max(0.001, (now - this._lastProgressAt) / 1000);
      const delta = this.done - this._lastProgressDone;
      const instant = delta / dt;
      this._speed = this._speed > 0 ? this._speed * 0.7 + instant * 0.3 : instant;
      this._lastProgressAt = now;
      this._lastProgressDone = this.done;

      const remaining = Math.max(0, this.totalSize - this.done);
      const eta = this._speed > 1024 ? remaining / this._speed : null;

      this._emit('progress', {
        phase: this.phase,
        done: this.done,
        total: this.totalSize,
        percent: this.totalSize ? (this.done / this.totalSize) * 100 : 0,
        speed: this._speed,
        eta,
      });
      this._saveState();
    }, this.progressIntervalMs);
  }

  _stopTimer() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  async _runWorkers() {
    const pending = this.chunks.filter((chunk) => chunk.done < chunk.length);
    if (pending.length === 0) return;

    const results = await Promise.allSettled(
      pending.map((chunk) => this._worker(chunk)),
    );

    if (this.paused || this.cancelled) return;

    const rejected = results.find((result) => result.status === 'rejected');
    if (rejected) {
      this._fail(
        rejected.reason?.message || 'Ocorreu um erro inesperado na transferência.',
      );
    }
  }

  async _worker(chunk) {
    let noProgressAttempts = 0;
    let lastLogAt = 0;

    while (chunk.done < chunk.length) {
      if (this.paused || this.cancelled || this.failed) return;

      // Sincroniza o contador com o tamanho real do ficheiro (pode ter havido
      // uma escrita parcial ou um encerramento abrupto).
      try {
        const st = await fsp.stat(chunk.file);
        let size = st.size;
        if (size > chunk.length) {
          await fsp.rm(chunk.file, { force: true });
          size = 0;
        }
        if (size !== chunk.done) {
          this.done += size - chunk.done;
          chunk.done = size;
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        if (chunk.done !== 0) {
          this.done -= chunk.done;
          chunk.done = 0;
        }
      }

      if (chunk.done >= chunk.length) return;

      const before = chunk.done;
      const part = this.parts[chunk.partIndex];
      const from = chunk.start + chunk.done;
      const to = chunk.end;
      const controller = new AbortController();
      this._controllers.add(controller);

      let stalled = false;
      let stallTimer = null;
      let handle = null;
      let failure = null;

      const clearStall = () => {
        if (stallTimer) {
          clearTimeout(stallTimer);
          stallTimer = null;
        }
      };
      const armStall = (ms) => {
        clearStall();
        stallTimer = setTimeout(() => {
          stalled = true;
          try { controller.abort(); } catch {}
        }, ms);
      };

      // Ligação e cabeçalhos: prazo próprio, o handshake TLS pode ser lento.
      armStall(this.connectTimeoutMs);

      try {
        const response = await fetch(part.url, {
          headers: {
            Range: `bytes=${from}-${to}`,
            'Accept-Encoding': 'identity',
            'User-Agent': USER_AGENT,
          },
          signal: controller.signal,
          redirect: 'follow',
        });

        if (response.status === 416) {
          if (chunk.done >= chunk.length) return;
          this._fail(
            `O servidor recusou o intervalo ${from}-${to} da parte ${chunk.partIndex + 1}.`,
          );
          return;
        }
        if (response.status === 403 || response.status === 404) {
          this._fail(
            `O GitHub recusou o download (HTTP ${response.status}). ` +
            'A release pode ter sido removida ou o asset está indisponível.',
          );
          return;
        }
        if (response.status === 429 || response.status >= 500) {
          // Limite temporário ou falha do servidor: o bloco catch faz backoff.
          throw new Error(
            `O GitHub devolveu HTTP ${response.status}; a tentar novamente.`,
          );
        }
        if (response.status !== 206) {
          this._fail(
            `O servidor não devolveu um intervalo válido (HTTP ${response.status}).`,
          );
          return;
        }
        if (!response.body) {
          this._fail('O servidor devolveu uma resposta sem corpo.');
          return;
        }

        // Dados: aborta se a ligação ficar demasiado tempo sem bytes novos,
        // para libertar o trabalhador e reabrir depressa um novo pedido.
        armStall(this.stallTimeoutMs);
        handle = await fsp.open(chunk.file, 'a');
        this._handles.add(handle);
        const reader = response.body.getReader();

        try {
          while (true) {
            if (this.paused || this.cancelled || this.failed) {
              try { await reader.cancel(); } catch {}
              return;
            }

            armStall(this.stallTimeoutMs);
            const { done, value } = await reader.read();
            armStall(this.stallTimeoutMs);
            if (done) break;

            let buffer = Buffer.from(
              value.buffer,
              value.byteOffset,
              value.byteLength,
            );
            const remaining = chunk.length - chunk.done;
            if (buffer.length > remaining) buffer = buffer.subarray(0, remaining);
            if (buffer.length === 0) continue;

            let written = 0;
            while (written < buffer.length) {
              const result = await handle.write(
                buffer,
                written,
                buffer.length - written,
              );
              if (!result.bytesWritten) {
                throw new Error('Falha de escrita no disco.');
              }
              written += result.bytesWritten;
            }

            chunk.done += buffer.length;
            this.done += buffer.length;

            if (chunk.done >= chunk.length) {
              try { await reader.cancel(); } catch {}
              break;
            }
          }
        } finally {
          try { await handle.close(); } catch {}
          this._handles.delete(handle);
          handle = null;
        }

        if (chunk.done >= chunk.length) {
          this._saveState(true);
          return;
        }
        failure = new Error('A ligação terminou antes do fim do fragmento.');
      } catch (error) {
        if (handle) {
          try { await handle.close(); } catch {}
          this._handles.delete(handle);
          handle = null;
        }
        if (this.paused || this.cancelled || this.failed) return;
        if (error?.name === 'AbortError') {
          if (!stalled) return;
          failure = new Error(
            `A ligação ficou ${Math.round(this.stallTimeoutMs / 1000)} s sem receber dados; a tentar novamente.`,
          );
        } else if (error && typeof error.message === 'string') {
          failure = error;
        } else {
          failure = new Error(String(error));
        }
      } finally {
        clearStall();
        this._controllers.delete(controller);
      }

      if (chunk.done >= chunk.length) {
        this._saveState(true);
        return;
      }

      const madeProgress = chunk.done > before;
      if (madeProgress) {
        // Se a ligação caiu mas recebeu dados, retoma depressa e não gasta
        // tentativas: o backoff longo só faz sentido quando nada avançou.
        noProgressAttempts = 0;
      } else {
        noProgressAttempts += 1;
      }

      if (noProgressAttempts >= this.maxRetries) {
        this._fail(
          `Falhou a faixa ${chunk.key} após ${noProgressAttempts} tentativas sem progresso: ${failure?.message || 'erro desconhecido'}`,
        );
        return;
      }

      const baseDelay = madeProgress
        ? Math.max(250, Math.round(this.retryDelayMs / 4))
        : Math.min(
            this.maxBackoffMs,
            this.retryDelayMs * Math.pow(1.5, Math.min(noProgressAttempts, 8)),
          );
      // Pequeno jitter para desencontrar os trabalhadores que caem juntos.
      const delay = Math.round(baseDelay * (0.75 + Math.random() * 0.5));

      const now = Date.now();
      if (!madeProgress || now - lastLogAt >= 8000) {
        lastLogAt = now;
        if (madeProgress) {
          this._log(
            `Ligação interrompida em ${chunk.key} após ${chunk.done}/${chunk.length} bytes; a retomar.`,
          );
        } else {
          this._log(
            `Nova tentativa ${chunk.key} (${noProgressAttempts}/${this.maxRetries}) ` +
            `em ${Math.max(1, Math.round(delay / 1000))}s: ${failure?.message || 'erro desconhecido'}`,
          );
        }
      }

      await sleep(delay);
    }
  }

  pause() {
    if (!this.running) {
      return { ok: false, error: 'Não há transferência em curso.' };
    }
    this.paused = true;
    this._abortAll();
    this._saveState(true);
    return { ok: true };
  }

  cancel() {
    if (!this.running) {
      return { ok: false, error: 'Não há transferência em curso.' };
    }
    this.cancelled = true;
    this._abortAll();
    this._saveState(true);
    return { ok: true };
  }

  _abortAll() {
    for (const controller of this._controllers) {
      try { controller.abort(); } catch {}
    }
    this._controllers.clear();
  }

  shutdown() {
    this.cancelled = true;
    this._abortAll();
    this._stopTimer();
    this._saveState(true);
  }

  async _joinAndVerify() {
    this.phase = 'join';
    this.joinDone = 0;
    this._emit('state', { state: 'joining' });

    const out = fs.createWriteStream(this.finalTmpPath, { flags: 'w' });
    let lastProgressEmit = 0;

    try {
      for (let p = 0; p < this.parts.length; p += 1) {
        const part = this.parts[p];
        const hash = crypto.createHash('sha256');
        const partChunks = this.chunks
          .filter((chunk) => chunk.partIndex === p)
          .sort((a, b) => a.index - b.index);

        for (const chunk of partChunks) {
          if (this.cancelled) throw new Error('Cancelado.');
          let read = 0;
          const stream = fs.createReadStream(chunk.file, {
            highWaterMark: 1024 * 1024,
          });

          for await (const buffer of stream) {
            if (this.cancelled) {
              stream.destroy();
              throw new Error('Cancelado.');
            }
            hash.update(buffer);
            if (!out.write(buffer)) await once(out, 'drain');
            read += buffer.length;
            this.joinDone += buffer.length;

            const now = Date.now();
            if (now - lastProgressEmit >= 100) {
              lastProgressEmit = now;
              this._emit('progress', {
                phase: 'join',
                done: this.joinDone,
                total: this.totalSize,
                percent: this.totalSize
                  ? (this.joinDone / this.totalSize) * 100
                  : 0,
                speed: null,
                eta: null,
              });
            }
          }

          if (read !== chunk.length) {
            throw new Error(
              `Fragmento incompleto: ${chunk.file} (${read}/${chunk.length}).`,
            );
          }
        }

        const got = hash.digest('hex');
        if (got !== part.sha256) {
          // Uma parte corrompida é apagada para ser transferida de novo.
          for (const chunk of partChunks) {
            try { await fsp.rm(chunk.file, { force: true }); } catch {}
            chunk.done = 0;
          }
          this._computeDone();
          this._saveState(true);
          throw new Error(
            `A parte ${p + 1} falhou a verificação SHA-256. ` +
            'Os fragmentos dessa parte foram apagados; tenta novamente.',
          );
        }
      }

      await new Promise((resolve, reject) => {
        out.end((error) => (error ? reject(error) : resolve()));
      });
    } catch (error) {
      try { out.destroy(); } catch {}
      try { await fsp.rm(this.finalTmpPath, { force: true }); } catch {}
      throw error;
    }

    this.phase = 'verify';
    this.verifyDone = 0;
    this.verifyTotal = this.totalSize;
    this._emit('state', { state: 'verifying' });

    const hash = crypto.createHash('sha256');
    lastProgressEmit = 0;
    for await (const buffer of fs.createReadStream(this.finalTmpPath, {
      highWaterMark: 4 * 1024 * 1024,
    })) {
      if (this.cancelled) throw new Error('Cancelado.');
      hash.update(buffer);
      this.verifyDone += buffer.length;

      const now = Date.now();
      if (now - lastProgressEmit >= 100) {
        lastProgressEmit = now;
        this._emit('progress', {
          phase: 'verify',
          done: this.verifyDone,
          total: this.verifyTotal,
          percent: this.verifyTotal
            ? (this.verifyDone / this.verifyTotal) * 100
            : 0,
          speed: null,
          eta: null,
        });
      }
    }

    const got = hash.digest('hex');
    if (got !== this.sha256) {
      try { await fsp.rm(this.finalTmpPath, { force: true }); } catch {}
      throw new Error(
        'O SHA-256 final não confere. O ficheiro foi removido; tenta novamente.\n' +
        `Esperado: ${this.sha256}\nObtido:   ${got}`,
      );
    }

    try {
      await fsp.rename(this.finalTmpPath, this.finalPath);
    } catch (error) {
      throw new Error(
        `Não foi possível renomear o ficheiro final: ${error.message}`,
      );
    }

    try {
      await fsp.rm(this.tempDir, { recursive: true, force: true });
    } catch {}

    this.phase = 'success';
    this._emit('state', {
      state: 'success',
      message: 'ISO transferida e verificada com sucesso.',
      path: this.finalPath,
    });
    this._emit('progress', {
      phase: 'success',
      done: this.totalSize,
      total: this.totalSize,
      percent: 100,
      speed: null,
      eta: null,
    });
  }

  async clean() {
    if (this.running) {
      return {
        ok: false,
        error: 'Pausa ou cancela a transferência antes de limpar.',
      };
    }
    try {
      await fsp.rm(this.tempDir, { recursive: true, force: true });
    } catch {}
    try {
      await fsp.rm(this.finalTmpPath, { force: true });
    } catch {}
    this.done = 0;
    this.chunks = [];
    this.phase = 'idle';
    this._emit('state', {
      state: 'idle',
      message: 'Ficheiros parciais removidos.',
    });
    return { ok: true };
  }
}

module.exports = { Downloader, TEMP_DIR_NAME };
