import 'server-only';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import type { DocDb } from './db';
import { FirestoreDb } from './firestore-db';
import { authorize, HttpError, type BusinessContext, type Role } from './tenancy';
import type { VerifiedUser } from './session';

let db: DocDb | null = null;

export function getDb(): DocDb {
  if (!adminDb) throw new HttpError(503, 'The server is not connected to Firebase yet.', 'server_not_configured');
  if (!db) db = new FirestoreDb(adminDb);
  return db;
}

/** Verifies the Firebase ID token from the Authorization header. Nothing else identifies the caller. */
export async function requireUser(request: Request): Promise<VerifiedUser> {
  if (!adminAuth) throw new HttpError(503, 'The server is not connected to Firebase yet.', 'server_not_configured');
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'Please sign in.');
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified === true,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
    };
  } catch {
    throw new HttpError(401, 'Your session has expired. Please sign in again.');
  }
}

/** Token check + membership check for the business the client named. */
export async function requireBusiness(
  request: Request,
  businessId: unknown,
  minRole: Role = 'viewer'
): Promise<{ user: VerifiedUser; ctx: BusinessContext; db: DocDb }> {
  const user = await requireUser(request);
  const database = getDb();
  const ctx = await authorize(database, user, businessId, minRole);
  return { user, ctx, db: database };
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return Response.json({ error: err.message, code: err.code || null }, { status: err.status });
  }
  // Log the error type only: request bodies and chat text never go to the logs.
  console.error('[api] unexpected error:', err instanceof Error ? err.constructor.name : 'unknown');
  return Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, 'Invalid request.');
  }
}

export function businessIdFromUrl(request: Request): string | null {
  return new URL(request.url).searchParams.get('businessId');
}
