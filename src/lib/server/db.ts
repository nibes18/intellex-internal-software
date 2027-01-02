// Minimal document-database interface used by all server code.
// Production uses Firestore (firestore-db.ts); tests use an in-memory copy (memory-db.ts).
// Keeping every read and write behind this interface means the tenant-scoping logic in
// repo.ts is the same code in tests and in production.

export type Doc = Record<string, unknown>;
export type DocWithId = Doc & { id: string };

export interface ListOptions {
  orderBy?: string;
  desc?: boolean;
  limit?: number;
}

export interface DocDb {
  get(path: string): Promise<Doc | null>;
  set(path: string, data: Doc, opts?: { merge?: boolean }): Promise<void>;
  delete(path: string): Promise<void>;
  list(collectionPath: string, opts?: ListOptions): Promise<DocWithId[]>;
  add(collectionPath: string, data: Doc): Promise<string>;
  increment(path: string, fields: Record<string, number>, extra?: Doc): Promise<void>;
  /** Atomic read-modify-write of one document. Return `data` to write it. */
  transact<T>(path: string, fn: (current: Doc | null) => { data?: Doc; result: T }): Promise<T>;
}
