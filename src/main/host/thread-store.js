const fsSync = require('node:fs');
const { promises: fs } = fsSync;
const path = require('node:path');
const { compactThread, hydrateThread } = require('./thread-storage');

const SCHEMA_VERSION = 3;

async function writeAtomic(file, value, serialized = null) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  // 记录文件走紧凑 JSON（机器读写，无缩进把体积/CPU 翻倍）；索引保持可读缩进
  const contents = serialized ?? JSON.stringify(value, null, 2);
  await fs.writeFile(tmp, contents);
  for (let attempt = 0; ; attempt++) {
    try { await fs.rename(tmp, file); return Buffer.byteLength(contents); }
    catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt === 9) { await fs.unlink(tmp).catch(() => {}); throw error; }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
}

function recordName(id) { return `${encodeURIComponent(id)}.json`; }

function summarize(thread) {
  const firstUser = (thread.messages ?? []).find(message => message.role === 'user');
  const fields = ['id', 'harnessId', 'title', 'titleLocked', 'cwd', 'originalCwd', 'nativeSessionId', 'nativeReadOnly', 'status', 'connectionStatus', 'createdAt', 'updatedAt', 'archived', 'section', 'sectionEnteredAt', 'sectionPosition', 'projectId', 'parentThreadId', 'ephemeral', 'gitInfo', 'workspace', 'isolation', 'harnessChain', 'pendingHandoff', 'options', 'model'];
  const summary = Object.fromEntries(fields.filter(key => thread[key] !== undefined).map(key => [key, thread[key]]));
  // 用户可粘贴任意长度文本：preview 截断，避免 index.json 随单条消息无界膨胀
  summary.preview = (firstUser?.text || thread.preview || thread.title || '').slice(0, 500);
  summary.messageCount = thread.messages?.length ?? thread.messageCount ?? 0;
  if (thread.recordBytes != null) summary.recordBytes = thread.recordBytes;
  return summary;
}

class ThreadStore {
  constructor(directory) {
    this.directory = directory;
    this.legacyFile = path.join(directory, 'threads.json');
    this.shardDirectory = path.join(directory, 'threads');
    this.recordsDirectory = path.join(this.shardDirectory, 'records');
    this.deletedDirectory = path.join(this.shardDirectory, 'deleted');
    this.indexFile = path.join(this.shardDirectory, 'index.json');
    this.file = this.indexFile;
    this.writing = false;
    this.pending = null;
    this.waiters = [];
    this.lastWritten = new Map(); // threadId → 已落盘记录的紧凑 JSON 字符串
  }
  async #readIndex() {
    try {
      const value = JSON.parse(await fs.readFile(this.indexFile, 'utf8'));
      if (value?.schemaVersion !== SCHEMA_VERSION || !Array.isArray(value.threads)) throw new Error('Unsupported sharded thread store; original files preserved');
      return value;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      // 索引损坏（坏块/杀软截断/手改）不能让整个 Host 拒启：回落孤儿记录恢复
      // （每条都过字段校验），下一次 save 会用健康索引原子覆盖坏文件
      console.warn(`[thread-store] index unreadable (${error.message}); recovering from record files`);
      return null;
    }
  }
  async #readLegacy() {
    try {
      const value = JSON.parse(await fs.readFile(this.legacyFile, 'utf8'));
      const threads = Array.isArray(value) ? value : value?.threads;
      if (!Array.isArray(threads)) throw new Error('Invalid legacy thread store; original file preserved');
      return threads.map(hydrateThread);
    } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  async loadIndex() {
    const index = await this.#readIndex();
    if (!index) {
      // 索引缺失或损坏：优先孤儿记录恢复（每条记录自带 id/harnessId/cwd 校验）；
      // 没有任何分片记录时才回落 legacy 单文件
      const orphans = await this.#unindexedRecords({ threads: [] });
      if (orphans.length) return this.#stubbed(orphans);
      return this.#readLegacy();
    }
    // A crash between writing a new record and atomically replacing the index
    // leaves a complete conversation that a cold start would otherwise hide.
    // A record is written before its index entry. A stale or replaced index
    // must not make a durable conversation disappear, regardless of its age.
    // Explicit deletions are recorded separately before the index is changed.
    const summaries = [...index.threads, ...await this.#unindexedRecords(index)];
    return this.#stubbed(summaries);
  }
  #stubbed(summaries) {
    return summaries.map(summary => ({
      ...summary,
      status: summary.status === 'working' ? 'interrupted' : summary.status === 'opening' ? 'ready' : summary.status,
      connectionStatus: 'ready',
      messages: [], tools: [], pendingApprovals: [], _storageStub: true,
    }));
  }
  async #unindexedRecords(index) {
    const known = new Set(index.threads.map(thread => thread.id));
    const entries = await fs.readdir(this.recordsDirectory, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const recovered = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      let id;
      try { id = decodeURIComponent(entry.name.slice(0, -5)); } catch { continue; }
      if (known.has(id)) continue;
      const file = path.join(this.recordsDirectory, entry.name);
      try {
        if (fsSync.existsSync(path.join(this.deletedDirectory, entry.name))) continue;
        const record = JSON.parse(await fs.readFile(file, 'utf8'));
        if (record?.id !== id || typeof record.harnessId !== 'string' || typeof record.cwd !== 'string') continue;
        recovered.push(summarize(record));
      } catch { /* An unreadable orphan must not block indexed conversations. */ }
    }
    recovered.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    return recovered;
  }
  async markRemoved(threadId) {
    // Persist intent before removing the index entry. If the process exits
    // between index commit and record unlink, startup must not revive it.
    await writeAtomic(path.join(this.deletedDirectory, recordName(threadId)), { id: threadId, deletedAt: Date.now() });
  }
  async load() {
    const index = await this.#readIndex();
    if (!index) {
      const orphans = await this.#unindexedRecords({ threads: [] }).catch(() => []);
      const records = await Promise.all(orphans.map(async summary => {
        try {
          return hydrateThread(JSON.parse(await fs.readFile(path.join(this.recordsDirectory, recordName(summary.id)), 'utf8')));
        } catch (error) {
          console.warn(`[thread-store] skipping unreadable record ${summary.id}: ${error.message}`);
          return null;
        }
      }));
      const loaded = records.filter(Boolean);
      return loaded.length ? loaded : this.#readLegacy();
    }
    const records = await Promise.all(index.threads.map(async summary => {
      try {
        return hydrateThread(JSON.parse(await fs.readFile(path.join(this.recordsDirectory, recordName(summary.id)), 'utf8')));
      } catch (error) {
        // 单条损坏记录只降级该线程为只读 stub，不再让整个 store.load() 全量失败
        console.warn(`[thread-store] record ${summary.id} unreadable (${error.message}); kept as stub`);
        return { ...summary, messages: [], tools: [], pendingApprovals: [], _storageStub: true, _storageDamaged: true };
      }
    }));
    return records;
  }
  hydrateInto(thread) {
    if (!thread?._storageStub) return thread;
    let record;
    try {
      record = hydrateThread(JSON.parse(fsSync.readFileSync(path.join(this.recordsDirectory, recordName(thread.id)), 'utf8')));
    } catch (error) {
      // 记录不可读：保留索引摘要 stub（列表/标题仍可见），不让 Host 因一个线程崩溃
      console.warn(`[thread-store] cannot hydrate record ${thread.id}: ${error.message}`);
      return thread;
    }
    // Reordering changes positions of cold peers in the index without loading
    // their records. The index position must win over an older record value.
    if (Object.hasOwn(thread, 'sectionPosition')) record.sectionPosition = thread.sectionPosition;
    for (const key of Object.keys(thread)) delete thread[key];
    Object.assign(thread, record);
    return thread;
  }
  save(threads) {
    this.pending = {
      index: { schemaVersion: SCHEMA_VERSION, savedAt: Date.now(), threads: threads.map(summarize) },
      records: threads.filter(thread => !thread._storageStub).map(thread => ({ id: thread.id, value: compactThread(thread) })),
    };
    const promise = new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
    void this.#drain();
    return promise;
  }
  async #drain() {
    if (this.writing) return;
    this.writing = true;
    while (this.pending) {
      const snapshot = this.pending; this.pending = null;
      const waiters = this.waiters; this.waiters = [];
      try {
        await fs.mkdir(this.recordsDirectory, { recursive: true });
        if (snapshot.records.length && !fsSync.existsSync(`${this.legacyFile}.bak`)) await fs.copyFile(this.legacyFile, `${this.legacyFile}.bak`).catch(error => { if (error.code !== 'ENOENT') throw error; });
        for (const record of snapshot.records) {
          // 记录级去重：紧凑序列化后与上次落盘字节相同即跳过磁盘写（save 是全线程
          // 快照语义，活跃会话增长时只有真正变化的记录才付出 IO）。CPU 仍需序列化
          // 一次，换取大库下的 O(变化量) 磁盘写。
          const contents = JSON.stringify(record.value);
          let bytes;
          if (this.lastWritten.get(record.id) === contents) {
            bytes = Buffer.byteLength(contents);
          } else {
            bytes = await writeAtomic(path.join(this.recordsDirectory, recordName(record.id)), record.value, contents);
            this.lastWritten.set(record.id, contents);
          }
          const summary = snapshot.index.threads.find(thread => thread.id === record.id);
          if (summary) summary.recordBytes = bytes;
        }
        await writeAtomic(this.indexFile, snapshot.index);
        for (const waiter of waiters) waiter.resolve();
      } catch (error) { for (const waiter of waiters) waiter.reject(error); }
    }
    this.writing = false;
  }
  remove(threadId) {
    this.lastWritten.delete(threadId);
    return fs.unlink(path.join(this.recordsDirectory, recordName(threadId))).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  async inspectFiles() {
    const index = await fs.stat(this.indexFile).catch(() => null);
    const legacy = await fs.stat(this.legacyFile).catch(() => null);
    const records = await fs.readdir(this.recordsDirectory, { withFileTypes: true }).catch(() => []);
    let recordBytes = 0;
    for (const entry of records) if (entry.isFile() && entry.name.endsWith('.json')) recordBytes += (await fs.stat(path.join(this.recordsDirectory, entry.name))).size;
    return { storageSchemaVersion: SCHEMA_VERSION, indexFile: this.indexFile, indexBytes: index?.size ?? 0, recordsDirectory: this.recordsDirectory, recordCount: records.filter(entry => entry.isFile() && entry.name.endsWith('.json')).length, recordBytes, legacyFile: this.legacyFile, legacyBytes: legacy?.size ?? 0 };
  }
}

module.exports = { ThreadStore };
