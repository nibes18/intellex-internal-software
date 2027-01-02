import 'server-only';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { Doc, DocDb, DocWithId, ListOptions } from './db';

export class FirestoreDb implements DocDb {
  constructor(private fs: Firestore) {}

  async get(path: string): Promise<Doc | null> {
    const snap = await this.fs.doc(path).get();
    return snap.exists ? (snap.data() as Doc) : null;
  }

  async set(path: string, data: Doc, opts?: { merge?: boolean }): Promise<void> {
    await this.fs.doc(path).set(data, { merge: Boolean(opts?.merge) });
  }

  async delete(path: string): Promise<void> {
    await this.fs.doc(path).delete();
  }

  async list(collectionPath: string, opts?: ListOptions): Promise<DocWithId[]> {
    let q: FirebaseFirestore.Query = this.fs.collection(collectionPath);
    if (opts?.orderBy) q = q.orderBy(opts.orderBy, opts.desc ? 'desc' : 'asc');
    if (opts?.limit) q = q.limit(opts.limit);
    const snap = await q.get();
    return snap.docs.map((d) => ({ ...(d.data() as Doc), id: d.id }));
  }

  async add(collectionPath: string, data: Doc): Promise<string> {
    const ref = await this.fs.collection(collectionPath).add(data);
    return ref.id;
  }

  async increment(path: string, fields: Record<string, number>, extra?: Doc): Promise<void> {
    const data: Doc = { ...(extra || {}) };
    for (const [k, v] of Object.entries(fields)) data[k] = FieldValue.increment(v);
    await this.fs.doc(path).set(data, { merge: true });
  }

  async transact<T>(path: string, fn: (current: Doc | null) => { data?: Doc; result: T }): Promise<T> {
    const ref = this.fs.doc(path);
    return this.fs.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const { data, result } = fn(snap.exists ? (snap.data() as Doc) : null);
      if (data) tx.set(ref, data);
      return result;
    });
  }
}
