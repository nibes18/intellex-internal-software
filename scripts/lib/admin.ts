// Shared helpers for the admin scripts. They use the Firebase Admin SDK with the
// service-account values from .env.local (or the shell environment).
import { existsSync } from 'node:fs';

export function loadEnv(): void {
  for (const file of ['.env.local', '.env']) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

export function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

export async function getAdmin() {
  loadEnv();
  const { adminAuth, adminDb } = await import('../../src/lib/firebase-admin');
  if (!adminAuth || !adminDb) {
    console.error('Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL or FIREBASE_PRIVATE_KEY. Set them in .env.local.');
    process.exit(1);
  }
  return { auth: adminAuth, db: adminDb, projectId: process.env.FIREBASE_PROJECT_ID };
}

export function validBusinessId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,40}$/.test(id);
}

type Admin = Awaited<ReturnType<typeof getAdmin>>;

/** Creates the business document if it is missing. Returns true when it was created. */
export async function ensureBusiness(
  admin: Admin,
  id: string,
  fields: { name: string; monthlyAiBudget: number; historicalImport: boolean },
  commit: boolean
): Promise<boolean> {
  const ref = admin.db.doc(`businesses/${id}`);
  if ((await ref.get()).exists) return false;
  if (commit) {
    await ref.set({ ...fields, plan: 'standard', createdAt: new Date().toISOString() });
  }
  return true;
}

/** Makes the person with this email an owner. Creates a password-less account if none exists. */
export async function ensureOwner(admin: Admin, businessId: string, email: string, commit: boolean): Promise<string> {
  const clean = email.trim().toLowerCase();
  let uid: string | null = null;
  let name = '';
  try {
    const user = await admin.auth.getUserByEmail(clean);
    uid = user.uid;
    name = user.displayName || '';
  } catch {
    uid = null;
  }
  if (!uid) {
    if (!commit) return `would create an account for ${clean} (they set a password with "Forgot password?" or use Google)`;
    const created = await admin.auth.createUser({ email: clean });
    uid = created.uid;
  }
  if (!commit) return `would make ${clean} an owner`;
  await admin.db.doc(`businesses/${businessId}/members/${uid}`).set(
    { role: 'owner', email: clean, name, addedAt: new Date().toISOString(), invitedBy: 'script' },
    { merge: true }
  );
  const userRef = admin.db.doc(`users/${uid}`);
  const existing = (await userRef.get()).data() || {};
  const ids = new Set<string>(Array.isArray(existing.businessIds) ? existing.businessIds : []);
  ids.add(businessId);
  await userRef.set(
    { email: clean, businessIds: [...ids], activeBusinessId: existing.activeBusinessId || businessId },
    { merge: true }
  );
  return `${clean} is an owner of ${businessId}`;
}
