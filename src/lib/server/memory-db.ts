import type { Doc, DocDb, DocWithId, ListOptions } from './db';

// In-memory DocDb for tests and the sample-question script. Not used in production.
export class MemoryDb implements DocDb {
  private docs = new Map<string, Doc>();
  private seq = 0;

  async get(path: string): Promise<Doc | null> {
    const d = this.docs.get(path);
    return d ? structuredClone(d) : null;
  }

  async set(path: string, data: Doc, opts?: { merge?: boolean }): Promise<void> {
    const current = opts?.merge ? this.docs.get(path) || {} : {};
    this.docs.set(path, { ...current, ...structuredClone(data) });
  }

  async delete(path: string): Promise<void> {
    this.docs.delete(path);
  }

  async list(collectionPath: string, opts?: ListOptions): Promise<DocWithId[]> {
    const prefix = `${collectionPath}/`;
    let rows: DocWithId[] = [];
    for (const [path, data] of this.docs) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (rest.includes('/')) continue; // deeper sub-collection
      rows.push({ ...structuredClone(data), id: rest });
    }
    if (opts?.orderBy) {
      const key = opts.orderBy;
      rows.sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')));
      if (opts.desc) rows.reverse();
    }
    if (opts?.limit) rows = rows.slice(0, opts.limit);
    return rows;
  }

  async add(collectionPath: string, data: Doc): Promise<string> {
    this.seq += 1;
    const id = `auto${String(this.seq).padStart(6, '0')}`;
    await this.set(`${collectionPath}/${id}`, data);
    return id;
  }

  async increment(path: string, fields: Record<string, number>, extra?: Doc): Promise<void> {
    const current = this.docs.get(path) || {};
    const next: Doc = { ...current, ...(extra || {}) };
    for (const [k, v] of Object.entries(fields)) next[k] = (Number(current[k]) || 0) + v;
    this.docs.set(path, next);
  }

  async transact<T>(path: string, fn: (current: Doc | null) => { data?: Doc; result: T }): Promise<T> {
    const { data, result } = fn(await this.get(path));
    if (data) this.docs.set(path, structuredClone(data));
    return result;
  }
}
